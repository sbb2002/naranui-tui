const net=require('node:net')
const {join}=require('node:path')
const {randomUUID}=require('node:crypto')
const {execFile}=require('node:child_process')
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
const held=['working','blocked','error']
const states=['idle','running','done','needs','error','starting','ended']
class Broker{
  constructor(update,enabled=true,{server,pipe,key}={}){
    this.update=update
    this.enabled=enabled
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
  async identify(){
    for(const p of this.peers.values())if(p.shell)p.pid=p.shell.pid
    const list=[...this.peers.values()].filter(p=>p.pid)
    if(!list.length||this.scanning)return
    this.scanning=true
    try{
      const found=await run('agents.py',list.map(p=>String(p.pid)))
      for(const peer of list){
        const {name='',pid,resumed}=found[peer.pid]||{}
        if(peer.auto!==name||peer.agent!==pid){
          peer.step=null
          mode.connect(peer,pid,resumed)
          peer.auto=name;peer.agent=pid;peer.ready=false
          if(!name)peer.reported='' // a crashed agent cannot clear its last report
          this.notify(peer)
        }
        peer.kept=false
        if(pid&&peer.ready)this.flush(peer)
        else if(pid&&!peer.sending&&['idle','done'].includes(peer.state)&&(peer.guide&&!peer.guide.read||peer.messages.some(m=>!m.read))){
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
    peer.sent=null
    this.notify(peer)
  }
  receipt(msg){
    const p=this.peers.get(msg.dst)
    const result={dst:msg.dst,seq:msg.seq,mode:msg.mode}
    if(msg.delivery==='submitted')return {...result,delivery:'submitted',enterSent:true,started:msg.started||null}
    if(msg.delivery==='draft')return {...result,delivery:'draft',enterSent:false,reason:'check_recipient_input'}
    if(msg.read)return {...result,delivery:'inbox',enterSent:false}
    if(!p)return {...result,delivery:'closed',enterSent:false}
    const blocked=[p.override,p.state].find(v=>v&&!['idle','done'].includes(v))
    const reason=!p.agent?'no_direct_agent':blocked||(p.override==='done'?'manual_done':'')||(!p.ready&&p.gate)||'checking'
    return {...result,delivery:'queued',enterSent:false,reason,check:'nara receipt '+msg.seq}
  }
  async flush(peer,direct,valid=()=>true){
    const guide=peer.guide
    if(direct&&(guide&&!guide.read||peer.messages.some(m=>!m.read)))return
    const instruction=guide&&!guide.read
    const msg=instruction?guide:direct||peer.messages.find(m=>!m.read)
    const pid=peer.agent
    const available=()=>valid()&&peer.guide===guide&&pid&&peer.agent===pid&&peer.ready&&!msg.read&&!held.includes(peer.reported)&&
      ['idle','done'].includes(peer.state)&&(!peer.override||peer.override==='idle')&&
      this.peers.get(peer.id)===peer
    if(!msg||peer.sending||!available())return
    peer.sending=true
    const current=async()=>{
      const found=await run('agents.py',[String(peer.pid)])
      return found[peer.pid]?.pid===pid&&this.peers.get(peer.id)===peer
    }
    try{
      if(!await current()||!available())return
      // A single PowerShell comment if the CLI exits during the handoff.
      const text=instruction?' # '+mode.text(peer):' # <nara from="'+msg.src+'"> '+msg.wire.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,' ')+' </nara>'+
        (msg.reply?' 답은 이 화면에만 쓰면 전달되지 않습니다. 처리한 뒤 셸에서 실행해 회신하세요: '+msg.reply:'')
      const revision=peer.revision,menus=peer.menus
      peer.ready=false
      if(peer.shell.write('\x1b[200~'+text+'\x1b[201~')===false)return
      msg.read=true
      msg.delivery='draft'
      await new Promise(resolve=>setTimeout(resolve,350))
      if(await current()&&valid()&&peer.guide===guide&&peer.revision===revision&&['idle','done'].includes(peer.state)&&
          (!peer.override||peer.override==='idle')&&peer.menus===menus&&!held.includes(peer.reported)){
        peer.ready=false
        peer.sent=instruction?null:msg;peer.sentAt=Date.now()
        if(peer.shell.write('\r')===false)peer.sent=null
        else{
          msg.delivery='submitted'
          peer.state='running'
        }
      }
    }catch{ /* unread messages retry, a partial draft is never pasted twice */ }
    finally{
      peer.sending=false
      if(msg.delivery)this.update({...this.info(peer),submitted:msg.delivery==='submitted'})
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
    const peer={id,key:this.key(id),reported:'',revision:0,state:'starting',auto:'',label:'',override:'',messages:this.kept?.get(id)||[],menus:0}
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
    return {...mode.state(peer),step:peer.step,id:peer.id,name:peer.label||peer.auto,auto:peer.auto,agent:peer.agent,ready:peer.ready,reported:peer.reported,state:peer.override||peer.state,
      override:peer.override,unread:peer.messages.filter(m=>!m.read).length,next:(this.seq.get(peer.id)||0)+1}
  }
  notify(peer){this.update(this.info(peer))}
  // An agent that has finished leaves its block, unless it has more to go on with. One that waits for the user stays on it.
  leave(peer){
    if(!peer.step||peer.step.next.length)return
    peer.step=null
    this.notify(peer)
  }
  snapshot(){
    return {enabled:this.enabled,peers:[...this.peers.values()].map(p=>this.info(p)),history:this.history.map(m=>({...m,...this.presentation.get(m),reason:this.receipt(m).reason}))}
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
          this.update({...this.info(peer),probe:true})
          this.flush(peer)
        }
        return {id:peer.id,...mode.state(peer),commands:'nara on | nara off | nara ls (열린 AI 터미널) | nara send n2 "내용" (다른 AI에게) | nara wait 30 (답 받기) | nara help'}
      // Not the folder itself: PowerShell 5.1 garbles Korean from a pipe, which would break the JSON.
      case 'ls':return {self:peer.id,a2a:this.enabled,peers:this.snapshot().peers.map(p=>({...p,sameProject:this.peers.get(p.id).boundary===peer.boundary}))}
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
        const messages=peer.messages.filter(m=>arg==='--all'||!m.read)
        for(const message of messages)message.read=true
        this.notify(peer)
        return {messages}
      }
      case 'receipt':{
        const msg=this.history.find(m=>m.src===peer.id&&String(m.seq)===arg)
        ensure(msg,'unknown or expired receipt')
        return this.receipt(msg)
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
    // Keep UI metadata out of CLI inbox responses. Names survive tab closure.
    const {display=body,...packet}=packed
    const entry={src,dst,...packet,mode:enabled?'A2A/1.1':'text',read:false}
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
    // Give a ready terminal time to paste and submit. The queue remains live on timeout.
    const deadline=Date.now()+2400
    while(target.agent&&this.peers.get(dst)===target&&Date.now()<deadline){
      // A program that reports its state soon shows whether it began. Without a report it stays unknown.
      if(entry.read&&!target.sending&&(entry.delivery!=='submitted'||entry.started||!target.reported))break
      if(!entry.read&&!target.sending&&(!['idle','done'].includes(target.state)||target.override&&target.override!=='idle'))break
      await new Promise(resolve=>setTimeout(resolve,60))
    }
    return this.receipt(entry)
  }
  close(){clearInterval(this.timer);this.server.close()}
}
module.exports={Broker,states}
