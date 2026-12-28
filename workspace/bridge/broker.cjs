const net=require('node:net')
const {join}=require('node:path')
const {randomUUID}=require('node:crypto')
const {execFile}=require('node:child_process')
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const run=(script,args=[],input={})=>new Promise((resolve,reject)=>{
  const child=execFile('python.exe',['-I','-B','-X','utf8',join(__dirname,script),...args],
    {windowsHide:true,timeout:5000},(err,out)=>{
      if(err)return reject(Error('Python bridge unavailable: '+script))
      try{
        const result=JSON.parse(out)
        if(result.error)reject(Error(result.error))
        else resolve(result)
      }catch{reject(Error('Invalid bridge response'))}
    })
  child.stdin.on('error',()=>{})
  child.stdin.end(JSON.stringify(input))
})
const ensure=(ok,msg)=>{if(!ok)throw Error(msg)}
const mode=require('./mode.cjs')
const compact=require('./compact.cjs')
const held=['working','blocked','error']
const states=['idle','running','done','needs','error','starting','ended']
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,Math.round(Number(n)||0)))

class Broker{
  constructor(update,enabled=true,{server,pipe,key,turnLimit=0,turnAutoReset=true,compactPct=40,staleMs=600000,verifySubmit=null}={}){
    this.update=update
    this.enabled=enabled
    this.turnLimit=clamp(turnLimit,0,50)
    this.turnAutoReset=turnAutoReset!==false
    this.turnUsed=0
    this.turnBonus=0
    this.compactPct=clamp(compactPct,0,90)
    this.staleMs=Math.max(0,Number(staleMs)||0)
    this.verifySubmit=typeof verifySubmit==='function'?verifySubmit:null
    this.peers=new Map()
    this.history=[]
    this.presentation=new WeakMap()
    this.seq=new Map()
    this.pipe=pipe||'\\\\.\\pipe\\naranui-'+randomUUID()
    this.key=key||(()=>randomUUID())
    this.server=server||net.createServer().listen(this.pipe)
    this.server.on('connection',socket=>this.receive(socket))
    this.timer=setInterval(()=>this.identify(),1000)
  }
  turnState(){
    const effective=this.turnLimit>0?this.turnLimit+this.turnBonus:0
    const remaining=effective>0?Math.max(0,effective-this.turnUsed):null
    return {used:this.turnUsed,limit:this.turnLimit,bonus:this.turnBonus,effective,remaining,
      autoReset:this.turnAutoReset,reached:effective>0&&this.turnUsed>=effective}
  }
  setTurnLimit(limit){
    this.turnLimit=clamp(limit,0,50)
    this.turnBonus=0
    this.update({turns:this.turnState()})
  }
  setTurnAutoReset(on){
    this.turnAutoReset=!!on
    this.update({turns:this.turnState()})
  }
  resetTurns(){
    this.turnUsed=0
    this.turnBonus=0
    this.update({turns:this.turnState()})
  }
  extendTurns(by=3){
    if(this.turnLimit>0){
      this.turnBonus+=Math.max(1,Math.min(20,Math.round(Number(by)||3)))
      this.update({turns:this.turnState()})
    }
  }
  noteHumanSubmit(){
    if(this.turnAutoReset&&(this.turnUsed>0||this.turnBonus>0))this.resetTurns()
  }
  setCompactPct(pct){
    this.compactPct=clamp(pct,0,90)
    for(const peer of this.peers.values()){
      this.refreshCompactFlag(peer)
      this.notify(peer)
      if(peer.ready)this.flush(peer)
    }
  }
  refreshCompactFlag(peer){
    const info=peer.compactInfo||compact.inspectAgent(peer.auto)
    peer.compactRecommended=!!(info.supported&&peer.mode!==false&&this.compactPct>0&&
      ((typeof peer.contextPct==='number'&&peer.contextPct>=this.compactPct)||peer.needsRecoveryCompact)&&!peer.compacting)
  }
  setContext(peer,pct,compacting=false){
    const nextPct=typeof pct==='number'&&Number.isFinite(pct)?clamp(pct,0,100):peer.contextPct
    const nextComp=!!compacting
    const changed=peer.contextPct!==nextPct||peer.compacting!==nextComp
    peer.contextPct=nextPct
    peer.compacting=nextComp
    if(nextComp){
      peer.needsRecoveryCompact=false
      peer.lastCompactAt=Date.now()
      peer.lastCompactTurn=peer.turnCount||0
    }
    this.refreshCompactFlag(peer)
    if(changed)this.notify(peer)
    if(peer.ready&&!peer.sending)this.flush(peer)
  }
  noteQuotaError(peer){
    let changed=false
    for(const m of peer.messages){
      if(!m.read){m.read=true;m.delivery='expired';m.expireReason='quota_exhausted';changed=true}
    }
    if(peer.used||peer.turnCount>0){
      peer.needsRecoveryCompact=true
      changed=true
    }
    this.refreshCompactFlag(peer)
    if(changed)this.notify(peer)
  }
  expireStale(peer){
    if(!this.staleMs)return false
    const now=Date.now()
    let changed=false
    for(const m of peer.messages){
      if(!m.read&&m.queuedAt&&now-m.queuedAt>this.staleMs){
        m.read=true;m.delivery='expired';m.expireReason='timeout_expired';changed=true
      }
    }
    if(changed)this.notify(peer)
    return changed
  }
  requestCompact(peer){
    const info=peer.compactInfo||compact.inspectAgent(peer.auto)
    if(!peer.agent||!info.supported)return false
    peer.pendingCompact={command:info.command,manual:true,at:Date.now()}
    this.update({...this.info(peer),probe:true})
    this.flush(peer)
    return true
  }
  cancelMessage(src,seq){
    const msg=this.history.find(m=>m.src===src&&String(m.seq)===String(seq))
    if(!msg||msg.read)return false
    msg.read=true
    msg.delivery='cancelled'
    const dst=this.peers.get(msg.dst)
    if(dst)this.notify(dst)
    return true
  }
  async identify(){
    for(const p of this.peers.values())if(p.shell)p.pid=p.shell.pid
    const list=[...this.peers.values()].filter(p=>p.pid)
    if(!list.length||this.scanning)return
    this.scanning=true
    try{
      const found=await run('agents.py',list.map(p=>String(p.pid)))
      for(const peer of list){
        this.expireStale(peer)
        const {name='',pid}=found[peer.pid]||{}
        if(peer.auto!==name||peer.agent!==pid){
          peer.step=null
          mode.connect(peer,pid)
          peer.auto=name;peer.agent=pid;peer.ready=false
          peer.compactInfo=compact.inspectAgent(name)
          peer.contextPct=null;peer.compacting=false;peer.compactRecommended=false
          peer.turnCount=0;peer.lastCompactAt=0;peer.lastCompactTurn=-1
          peer.needsRecoveryCompact=false;peer.pendingCompact=null
          if(!name)peer.reported='' // a crashed agent cannot clear its last report
          this.notify(peer)
        }
        peer.kept=false
        const wantsCompact=!!peer.pendingCompact||compact.shouldAutoCompact(peer,{targetPct:this.compactPct}).run
        if(pid&&peer.ready)this.flush(peer)
        else if(pid&&!peer.sending&&['idle','done'].includes(peer.state)&&(wantsCompact||peer.guide&&!peer.guide.read||peer.messages.some(m=>!m.read))){
          // Some keys leave a blank input unchanged. No terminal render follows them.
          this.update({...this.info(peer),probe:true})
        }
      }
    }catch{ /* manual labels remain available */ }
    finally{this.scanning=false}
  }
  // What the program itself reports (OSC 7501). Empty when it reports nothing.
  report(peer,state){
    if(peer.reported===state)return
    peer.reported=state
    // Also cancels an Enter that is waiting, even if this state clears before it is due.
    if(held.includes(state)){peer.ready=false;peer.revision++}
    // Only the first report soon after an Enter can be about that message.
    if(peer.sent&&state==='working'&&Date.now()-peer.sentAt<10000)peer.sent.started=true
    if(state==='working')peer.turnCount=(peer.turnCount||0)+1
    peer.sent=null
    this.notify(peer)
  }
  receipt(msg){
    const p=this.peers.get(msg.dst)
    const result={dst:msg.dst,seq:msg.seq,mode:msg.mode}
    if(msg.delivery==='submitted')return {...result,delivery:'submitted',enterSent:true,started:msg.started||null}
    if(msg.delivery==='draft')return {...result,delivery:'draft',enterSent:false,reason:msg.failReason||'check_recipient_input'}
    if(msg.delivery==='cancelled')return {...result,delivery:'cancelled',enterSent:false,reason:'cancelled'}
    if(msg.delivery==='expired')return {...result,delivery:'expired',enterSent:false,reason:msg.expireReason||'timeout_expired'}
    if(msg.read)return {...result,delivery:'inbox',enterSent:false}
    if(!p)return {...result,delivery:'closed',enterSent:false}
    const blocked=[p.override,p.state].find(v=>v&&!['idle','done'].includes(v))
    const reason=!p.agent?'no_direct_agent':blocked||(p.override==='done'?'manual_done':'')||(!p.ready&&p.gate)||'checking'
    return {...result,delivery:'queued',enterSent:false,reason,check:'nara receipt '+msg.seq}
  }
  async flush(peer,direct,valid=()=>true){
    this.expireStale(peer)
    const guide=peer.guide
    const manualCompact=peer.pendingCompact
    const autoCompact=!manualCompact?compact.shouldAutoCompact(peer,{targetPct:this.compactPct}):{run:false}
    const compactJob=manualCompact||(autoCompact.run?{command:autoCompact.command,reason:autoCompact.reason}:null)
    if(direct&&(guide&&!guide.read||compactJob||peer.messages.some(m=>!m.read)))return
    const instruction=guide&&!guide.read
    const isCompact=!instruction&&!!compactJob
    const msg=instruction?guide:isCompact?compactJob:direct||peer.messages.find(m=>!m.read)
    const pid=peer.agent
    const available=()=>valid()&&peer.guide===guide&&pid&&peer.agent===pid&&peer.ready&&
      (isCompact?true:!msg.read)&&!held.includes(peer.reported)&&
      ['idle','done'].includes(peer.state)&&(!peer.override||peer.override==='idle')&&
      this.peers.get(peer.id)===peer
    if(!msg||peer.sending||!available())return
    peer.sending=true
    const current=async()=>{
      for(let attempt=0;attempt<2;attempt++){
        try{
          const found=await run('agents.py',[String(peer.pid)])
          return found[peer.pid]?.pid===pid&&this.peers.get(peer.id)===peer
        }catch{
          if(attempt)return false
          await sleep(150)
        }
      }
      return false
    }
    const isGemini=['Antigravity','Gemini'].includes(peer.auto)
    try{
      if(!await current()||!available())return
      // A single PowerShell comment if the CLI exits during the handoff (except explicit slash commands like /compact).
      const text=isCompact?compactJob.command:instruction?' # '+mode.text(peer):
        ' # <nara from="'+msg.src+'"'+(peer.mode?' level="'+peer.level+'"':'')+'> '+
        msg.wire.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,' ')+' </nara>'+
        (msg.reply?' 답은 이 화면에만 쓰면 전달되지 않습니다. 처리한 뒤 셸에서 실행해 회신하세요: '+msg.reply:'')
      const probe=isCompact?compactJob.command:instruction?'# NARANUI':'<nara from="'+msg.src+'"'
      const revision=peer.revision,menus=peer.menus
      peer.ready=false
      peer.pasting=isCompact?'command':'message'
      this.update({...this.info(peer),pasting:peer.pasting})
      if(peer.shell.write('\x1b[200~'+text+'\x1b[201~')===false)return
      if(isCompact){
        peer.pendingCompact=null
        peer.needsRecoveryCompact=false
        peer.lastCompactAt=Date.now()
        peer.lastCompactTurn=peer.turnCount||0
      }else{
        msg.read=true
        msg.delivery='draft'
      }
      // Give slow TUIs (notably agy/Gemini and large pastes) enough time to finish bracketed paste parsing before Enter.
      const settleMs=(isGemini?450:350)+Math.min(450,Math.floor(text.length/350)*100)
      await sleep(settleMs)
      const safeToSubmit=async()=>await current()&&valid()&&peer.guide===guide&&peer.revision===revision&&
        ['idle','done'].includes(peer.state)&&(!peer.override||peer.override==='idle')&&
        (isCompact||peer.menus===menus)&&!held.includes(peer.reported)
      if(await safeToSubmit()){
        peer.ready=false
        peer.pasting=''
        peer.sent=(instruction||isCompact)?null:msg;peer.sentAt=Date.now()
        if(peer.shell.write('\r')===false){peer.sent=null}
        else{
          if(!isCompact)msg.delivery='submitted'
          peer.state='running'
          peer.turnCount=(peer.turnCount||0)+1
          this.update({...this.info(peer),pasting:'',submitted:!isCompact})
          // Verify that the TUI actually accepted Enter (catches swallowed Enter on agy/Gemini or slow pastes).
          if(this.verifySubmit){
            const waitOrWorking=async ms=>{
              for(const end=Date.now()+ms;Date.now()<end;await sleep(60)){
                if(peer.reported==='working'||peer.sent?.started||peer.revision!==revision)return true
              }
              return peer.reported==='working'||!!peer.sent?.started
            }
            const retryWaits=isGemini?[600,750,850]:[450,700]
            let retries=0
            for(const waitMs of retryWaits){
              if(await waitOrWorking(waitMs))break
              if(peer.revision!==revision||(!isCompact&&peer.menus!==menus)||held.includes(peer.reported))break
              const verdict=await this.verifySubmit(peer.id,probe).catch(()=>'unknown')
              if(verdict!=='stuck')break
              if(!await current())break
              if(peer.shell.write('\r')===false)break
              retries++
            }
            if(retries&&peer.reported!=='working'&&!peer.sent?.started){
              await waitOrWorking(650)
              const finalVerdict=await this.verifySubmit(peer.id,probe).catch(()=>'unknown')
              if(finalVerdict==='stuck'&&peer.reported!=='working'&&!peer.sent?.started){
                if(!isCompact){
                  msg.delivery='draft'
                  msg.failReason='enter_not_accepted'
                }
                peer.state='idle'
                peer.sent=null
              }
            }
          }
        }
      }
    }catch{ /* unread messages retry, a partial draft is never pasted twice */ }
    finally{
      peer.pasting=''
      peer.sending=false
      this.refreshCompactFlag(peer)
      this.update({...this.info(peer),pasting:'',submitted:!isCompact&&msg?.delivery==='submitted'})
    }
  }
  receive(socket){
    let data='',handled=false
    socket.setTimeout(9000,()=>socket.destroy())
    socket.setEncoding('utf8')
    socket.on('error',()=>socket.destroy())
    socket.on('data',async chunk=>{
      if(handled)return
      data+=chunk
      if(data.length>65536)return socket.destroy()
      if(!data.includes('\n'))return
      handled=true
      try{
        const {id,key,action,args}=JSON.parse(data)
        const peer=this.peers.get(id)
        ensure(peer&&peer.key===key,'unknown session')
        ensure(Array.isArray(args)&&args.every(x=>typeof x==='string'),'invalid arguments')
        socket.end(JSON.stringify(await this.command(peer,action,args)))
      }catch(e){socket.end(JSON.stringify({error:e.message}))}
    })
  }
  register(number){
    const id='n'+number
    const peer={id,key:this.key(id),reported:'',revision:0,state:'starting',auto:'',label:'',override:'',
      messages:this.kept?.get(id)||[],menus:0,pasting:'',contextPct:null,compacting:false,
      compactInfo:compact.inspectAgent(''),compactRecommended:false,turnCount:0,lastCompactAt:0,
      lastCompactTurn:-1,needsRecoveryCompact:false,pendingCompact:null,used:false}
    this.kept?.delete(id)
    const saved=this.savedModes?.get(id)
    peer.level=mode.levels.includes(saved?.level)?saved.level:'L2'
    peer.mode=saved?.mode!==false
    peer.modePinned=saved?.modePinned??!!saved
    peer.levelPinned=saved?.levelPinned??!!saved?.level
    peer.guide=saved?.guide
    this.savedModes?.delete(id)
    this.peers.set(id,peer)
    return {NARANUI_PIPE:this.pipe,NARANUI_ID:id,NARANUI_KEY:peer.key}
  }
  info(peer){
    return {...mode.state(peer),step:peer.step,id:peer.id,name:peer.label||peer.auto,auto:peer.auto,agent:peer.agent,
      ready:peer.ready,reported:peer.reported,state:peer.override||peer.state,override:peer.override,
      unread:peer.messages.filter(m=>!m.read).length,next:(this.seq.get(peer.id)||0)+1,
      contextPct:peer.contextPct,compacting:peer.compacting,compactInfo:peer.compactInfo,
      compactRecommended:peer.compactRecommended,needsRecoveryCompact:peer.needsRecoveryCompact,
      compactPct:this.compactPct,turns:this.turnState()}
  }
  notify(peer){this.update(this.info(peer))}
  // An agent that has finished leaves its block, unless it has more to go on with. One that waits for the user stays on it.
  leave(peer){
    if(!peer.step||peer.step.next.length)return
    peer.step=null
    this.notify(peer)
  }
  snapshot(){
    return {enabled:this.enabled,turns:this.turnState(),compactPct:this.compactPct,
      peers:[...this.peers.values()].map(p=>this.info(p)),
      history:this.history.map(m=>({...m,...this.presentation.get(m),reason:this.receipt(m).reason}))}
  }
  // Everything the next window needs to go on with the same terminals: history, unread messages and sequence numbers.
  dump(){
    const all=new Set([...this.history,...[...this.peers.values()].flatMap(p=>p.messages)])
    const modes=[...this.peers.values()].map(({id,mode,guide,level,modePinned,levelPinned})=>[id,{mode,guide,level,modePinned,levelPinned}])
    return {modes,seq:[...this.seq],messages:[...all].map(m=>({entry:m,show:this.presentation.get(m),recent:this.history.includes(m)}))}
  }
  // ids: terminals that are still running. Messages to any other stay in the history only.
  restore({seq,messages,modes=[]},ids){
    this.savedModes=new Map(modes.filter(([id])=>ids.includes(id)))
    this.kept=new Map(ids.map(id=>[id,[]]))
    this.seq=new Map(seq)
    for(const {entry,show,recent} of messages){
      this.presentation.set(entry,show)
      if(recent)this.history.push(entry)
      this.kept.get(entry.dst)?.push(entry)
    }
  }
  async command(peer,action,args){
    const [arg,...rest]=args
    switch(action){
      case 'mode':
        ensure(args.length<=1&&(!args.length||['on','off'].includes(arg)),'nara [on|off]')
        if(arg){
          peer.modePinned=true
          if(arg==='off')peer.step=null
          mode.setMode(peer,arg==='on')
          this.refreshCompactFlag(peer)
          this.notify(peer)
        }
        return {id:peer.id,...mode.state(peer),turns:this.turnState(),compactPct:this.compactPct,
          commands:'nara on | nara off | nara ls (열린 AI 터미널) | nara send n2 "내용" | nara cancel 순번|--all | nara wait 30 | nara help'}
      // Not the folder itself: PowerShell 5.1 garbles Korean from a pipe, which would break the JSON.
      case 'ls':return {self:peer.id,a2a:this.enabled,turns:this.turnState(),
        peers:this.snapshot().peers.map(p=>({...p,sameProject:this.peers.get(p.id).boundary===peer.boundary}))}
      case 'name':{
        const label=args.join(' ').trim()
        ensure(label&&label.length<=32&&!/[\x00-\x1f]/.test(label),'invalid label')
        peer.label=label==='auto'?'':label
        break
      }
      case 'step':{
        ensure(arg&&(arg!=='--clear'||!rest.length),'nara step ID [다음ID …] | nara step --clear')
        if(arg==='--clear')peer.step=null
        else{
          ensure(peer.mode,'NARANUI OFF')
          const project=require('../project.cjs').design(peer.cwd,peer.boundary)
          ensure(project?.pipeline&&args.every(id=>Object.hasOwn(project.pipeline.nodes,id)),'unknown design block')
          // The first is in work, the others are assigned. Moving on without a new list keeps what is left of the old one.
          const left=rest.length?rest:peer.step?.root===project.root?peer.step.next:[]
          peer.step={root:project.root,id:arg,next:[...new Set(left)].filter(id=>id!==arg)}
        }
        break
      }
      // The block memos of the project this terminal is in. Agents add; editing and deleting stay with the user.
      case 'note':
      case 'notes':{
        ensure(action==='note'?args.length>1:args.length<2,'nara notes [ID] | nara note ID "메모"')
        const project=require('../project.cjs').design(peer.cwd,peer.boundary),store=require('../notes.cjs')
        ensure(project?.pipeline&&(!arg||Object.hasOwn(project.pipeline.nodes,arg)),'unknown design block')
        const notes=action==='note'?store.change(project,{op:'add',node:arg,body:rest.join(' ')},peer.label||peer.auto||peer.id):store.load(project.root).notes
        return {notes:arg?{[arg]:notes[arg]||[]}:notes}
      }
      case 'status':
        ensure([...states.slice(0,5),'auto'].includes(arg),'invalid status')
        if(['idle','done'].includes(arg))this.leave(peer)
        peer.override=arg==='auto'?'':arg
        break
      case 'inbox':{
        ensure(!arg||arg==='--all','expected inbox or inbox --all')
        this.expireStale(peer)
        const messages=peer.messages.filter(m=>arg==='--all'||!m.read)
        for(const message of messages)message.read=true
        this.notify(peer)
        return {messages}
      }
      case 'receipt':{
        const msg=this.history.find(m=>m.src===peer.id&&String(m.seq)===arg)
        ensure(msg,'unknown or expired receipt')
        const dst=this.peers.get(msg.dst)
        if(dst)this.expireStale(dst)
        return this.receipt(msg)
      }
      case 'cancel':{
        ensure(arg&&!rest.length,'nara cancel SEQ | nara cancel --all')
        const targets=arg==='--all'?this.history.filter(m=>m.src===peer.id&&!m.read):
          this.history.filter(m=>m.src===peer.id&&String(m.seq)===arg)
        ensure(arg==='--all'||targets.length,'unknown or expired receipt')
        let cancelled=0
        for(const m of targets){
          if(!m.read){
            m.read=true;m.delivery='cancelled';cancelled++
            const dst=this.peers.get(m.dst)
            if(dst)this.notify(dst)
          }
        }
        return {cancelled,seqs:targets.filter(m=>m.delivery==='cancelled').map(m=>m.seq)}
      }
      case 'send':
      case 'reply':return this.deliver(peer.id,arg,rest.join(' '),action==='reply')
      default:throw Error('unknown action')
    }
    this.notify(peer)
    return this.info(peer)
  }
  async deliver(src,dst,body,isReply=false,valid){
    ensure(typeof body==='string'&&body.trim()&&body.length<=8192&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body),'invalid message')
    const peer=this.peers.get(src)
    const target=this.peers.get(dst)
    ensure(target&&src!==dst&&(src==='human'||peer),'invalid recipient or sender')
    // Enforce A2A turn limit on agent-initiated sends (never block replies or human requests).
    if(src!=='human'&&!isReply){
      const turns=this.turnState()
      if(turns.reached){
        this.update({turns})
        throw Error(`A2A 턴 제한(${turns.used}/${turns.effective})에 도달했습니다. 사용자에게 현재까지 결과를 보고하고 승인을 받으세요.`)
      }
    }
    const enabled=this.enabled
    const next=(this.seq.get(src)||0)+1
    const packed=enabled?await run('frame.py',[],{src,dst,seq:next,body}):{seq:next,wire:body}
    ensure(this.enabled===enabled&&this.peers.get(dst)===target&&this.peers.get(src)===peer,'session or mode changed')
    ensure((this.seq.get(src)||0)+1===next,'concurrent send, retry')
    if(target.messages.length>=100){
      const index=target.messages.findIndex(m=>m.read)
      ensure(index>=0,'recipient inbox full')
      target.messages.splice(index,1)
    }
    this.seq.set(src,packed.seq)
    if(src!=='human'&&!isReply)this.turnUsed++
    // Keep UI metadata out of CLI inbox responses. Names survive tab closure.
    const {display=body,...packet}=packed
    const entry={src,dst,...packet,mode:enabled?'A2A/1.1':'text',read:false,queuedAt:Date.now()}
    // Agents answer on their own screen unless told where to reply. A reply carries no such note, so two agents do not answer each other forever.
    if(peer&&!isReply)entry.reply='nara reply '+src+" '답변' (여러 줄이나 따옴표가 있으면 nara reply "+src+' --file 파일경로)'
    this.presentation.set(entry,{display,at:Date.now(),
      sender:src==='human'?'나':peer.label||peer.auto||src,
      agent:peer?.auto||'',recipient:target.label||target.auto||dst})
    // A block edit is bound to the reviewed project, session and agent.
    // Never leave it in a queue that could later reach a different process.
    if(valid){
      ensure(src==='human'&&valid(),'대상 터미널이 변경되었습니다.')
      await this.flush(target,entry,valid)
      ensure(entry.delivery,'전송하지 않았습니다. 에이전트가 대기 중이고 입력창이 비어 있는지 확인하세요.')
    }
    target.messages.push(entry)
    this.history.push(entry)
    if(this.history.length>100)this.history.shift()
    const letter={from:src,to:dst}
    if(valid){this.update({...this.info(target),letter});return this.receipt(entry)}
    this.update({...this.info(target),letter,probe:true})
    this.flush(target)
    // Give a ready terminal time to paste, submit and verify Enter (including agy/Gemini retry window).
    const deadline=Date.now()+3500
    while(target.agent&&this.peers.get(dst)===target&&Date.now()<deadline){
      // A program that reports its state soon shows whether it began. Without a report it stays unknown.
      if(entry.read&&!target.sending&&(entry.delivery!=='submitted'||entry.started||!target.reported))break
      if(!entry.read&&!target.sending&&(!['idle','done'].includes(target.state)||target.override&&target.override!=='idle'))break
      await sleep(60)
    }
    const receipt=this.receipt(entry)
    if(src!=='human'&&!isReply&&this.turnLimit>0)receipt.turns=this.turnState()
    return receipt
  }
  close(){clearInterval(this.timer);this.server.close()}
}
module.exports={Broker,states}
