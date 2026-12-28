const {app,BrowserWindow,ipcMain,session,dialog,Notification,clipboard} = require('electron')
const {join,resolve,basename,dirname}=require('node:path')
if(process.platform==='win32')app.setAppUserModelId(process.execPath)
const pty=require('@lydell/node-pty')
const base=resolve(__dirname,'..')
let root=app.getPath('home'),chosen=false
const {design,usable,branch}=require('./project.cjs')
const projects=require('./setup.cjs')
let selection=null,activeTab
// An existing folder is only changed after the user picked it in a dialog. For a new one the renderer names the place, and nothing that exists is touched.
ipcMain.handle('setup',async(e,action,options)=>{
  if(!win||e.senderFrame!==win.webContents.mainFrame)return
  try{
    if(action==='create')return {root:usable(prefs.place)?prefs.place:app.getPath('documents')}
    const title={open:'프로젝트 열기',place:'새 프로젝트를 만들 위치',convert:'나란히로 전환할 폴더'}[action]
    if(title){
      const {filePaths}=await dialog.showOpenDialog(win,{title,...usable(options)&&{defaultPath:options},properties:['openDirectory']})
      if(!filePaths.length)return {cancelled:true}
      selection=null
      const dir=projects.local(filePaths[0],action==='place')
      const info=action==='convert'?projects.inspect(dir):{root:dir}
      if(action!=='place')selection={action,dir}
      return info
    }
    let result
    if(action==='make')result=projects.setup(options.place,{...options,create:true})
    else{
      if(action!=='finish'||!selection)throw Error('폴더를 다시 선택하세요.')
      const {action:kind,dir}=selection
      result=kind==='open'?{root:dir}:projects.setup(dir,{...options,create:false})
      selection=null
    }
    root=result.root
    prefs.place=dirname(root)
    savePrefs()
    return result
  }catch(error){return {error:error.message}}
})
ipcMain.handle('project',async(e,choose)=>{
  if(!win||e.senderFrame!==win.webContents.mainFrame)return
  await ready
  return {root,dirs,cwds,terminals:restored,last,coreError,activeTab,landing:!chosen&&!restored.length}
})
ipcMain.handle('branch',(e,dir)=>win&&e.senderFrame===win.webContents.mainFrame?branch(dir):'')
const changes=require('./review.cjs')
const reviewFolder=()=>join(app.getPath('userData'),'design-baselines')
ipcMain.handle('review',async(e,action,dir,id,payload)=>{
  if(!win||e.senderFrame!==win.webContents.mainFrame)throw Error('workspace only')
  try{
    if(action==='prepare')return changes.prepare(broker,dir,id,root)
    if(action==='send')return await changes.sendRequest(broker,dir,id,payload,root)
    if(action==='note'){
      const project=design(dir,root)
      if(project?.root!==dir)throw Error('프로젝트가 변경됐습니다.')
      return {notes:require('./notes.cjs').change(project,{...payload,node:id},'사람')}
    }
    if(action==='save'){
      const project=design(dir,root)
      if(!project?.pipeline||project.root!==dir||JSON.stringify(project.pipeline)!==payload)
        throw Error('설계도가 변경됐습니다. 최신 설계도를 확인하세요.')
      return changes.baseline(reviewFolder(),project,true)
    }
    throw Error('알 수 없는 작업')
  }catch(e){return {error:e.message}}
})
// The 설계도 of the project around a folder, looking no further up than within. With pick, the user chooses the folder.
ipcMain.handle('plan',async(e,dir,pick,within)=>{
  if(!win||e.senderFrame!==win.webContents.mainFrame)return
  if(!pick)return changes.review(reviewFolder(),design(dir,within))
  const {filePaths}=await dialog.showOpenDialog(win,{title:'설계도를 볼 프로젝트 폴더',defaultPath:usable(dir)?dirname(dir):root,properties:['openDirectory']})
  if(filePaths.length)return {data:await changes.review(reviewFolder(),design(filePaths[0])),dir:filePaths[0],name:basename(filePaths[0])}
})
// Where the program in a terminal runs. It may have started right after a cd, before any prompt could report the folder.
ipcMain.handle('where',async(e,id)=>{
  if(!win||e.senderFrame!==win.webContents.mainFrame||!core)return
  const found=(await core.list().catch(()=>[])).find(t=>t.labels.n===String(id))
  return found?.foreground?.cwd
})
const tabNotes=new Map()
function tabAlert(id,status,name){
  if(!Notification.isSupported())return
  tabNotes.get(id)?.close()
  const note=new Notification({title:`${name} · ${status==='needs'?'확인 필요':'오류'}`,body:`${basename(broker.peers.get('n'+id)?.cwd||root)} · n${id}`})
  tabNotes.set(id,note)
  note.on('click',()=>{
    if(!win||win.isDestroyed())return
    if(win.isMinimized())win.restore()
    win.show();win.focus()
    win.webContents.send('reveal',id)
  })
  note.show()
}
const shells=new Map(),ending=new Map()
// Keeps count of programs that were told to end, until that is confirmed.
function end(shell){
  if(ending.get(shell))return // already on its way; a failed attempt (null) may be repeated
  ending.set(shell,Promise.resolve(shell.kill()).then(()=>{ending.delete(shell)},()=>{ending.set(shell,null)}))
}
const {Broker,states}=require('./bridge/broker.cjs')
const fs=require('node:fs')
const net=require('node:net')
const crypto=require('node:crypto')
const {Core,CLEAN}=require('./core.cjs')
const testing=process.argv.includes('--test-hidden')
// Chromium's caches cannot be shared: a second NARANUI (or a test) would only get errors. Each takes the first folder whose owner is gone.
for(let n=0;;n++){
  const dir=join(testing?require('node:os').tmpdir():app.getPath('userData'),'naranui-session',String(n)),owner=join(dir,'owner')
  try{process.kill(Number(fs.readFileSync(owner,'utf8')),0);continue}catch(e){if(e.code==='EPERM')continue}
  fs.mkdirSync(dir,{recursive:true})
  fs.writeFileSync(owner,String(process.pid))
  app.setPath('sessionData',dir)
  break
}
// Not localStorage: with a second window open, Chromium waits 6 s for its lock.
const workflow=require('./bridge/mode.cjs')
const overlay=theme=>theme==='light'?{color:'#eef0f9',symbolColor:'#191b33',height:45}:{color:'#101222',symbolColor:'#e9f1ff',height:45}
const prefs={theme:'dark',a2a:true,view:'bubble',town:true,turnLimit:5,turnAutoReset:true,compactPct:40}
const savePrefs=()=>{if(!testing)try{fs.writeFileSync(settings,JSON.stringify(prefs))}catch(error){console.error(error)}}
let win,broker,settings,core,coreError='',restored=[],mail,keep=false,last=0,cwds={},dirs={}
const powershell=()=>join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
// Every prompt reports its folder (OSC 9;9), so the 설계도 can follow cd.
const HOOK='function global:/nara {nara.cmd @args};$global:nara_prompt=$function:prompt;function global:prompt{"$([char]27)]9;9;$($PWD.ProviderPath)$([char]7)"+(& $global:nara_prompt)}'
// The same for cmd and Git Bash when started inside a terminal; both read their prompt from the environment.
const PROMPTS={PROMPT:'$e]9;9;$P$e\\'+(process.env.PROMPT||'$P$G'),
  PROMPT_COMMAND:`printf '\\033]9;9;%s\\033\\\\' "$(pwd -W 2>/dev/null)"`+(process.env.PROMPT_COMMAND?';'+process.env.PROMPT_COMMAND:'')}
const lost={lost:'프로그램을 찾을 수 없습니다.',holder_lost:'터미널 프로세스가 예기치 않게 종료됐습니다.',
  server_stop:'Herdr Core가 중지됐습니다.',host_shutdown:'Windows가 종료됐습니다.',stopped_by_restart:'Herdr Core 재시작 중에 종료됐습니다.',killed:'외부에서 종료했습니다.'}
const listen=pipe=>new Promise(resolve=>{
  const server=net.createServer()
  server.once('error',()=>resolve())
  server.listen(pipe,()=>resolve(server))
})
// The app's own core: separate session, state and config, so the user's Herdr is never touched.
async function startCore(){
  const exe=join(base,'vendor','herdr-core','herdr-core.exe')
  if(process.env.NARANUI_BACKEND==='native')return
  if(!fs.existsSync(exe)){coreError='동봉 파일이 없습니다.';return}
  const kept=process.env.NARANUI_CORE_HOME
  const home=testing?kept||fs.mkdtempSync(join(require('node:os').tmpdir(),'nara-core-')):join(app.getPath('userData'),'herdr-core')
  const hash=text=>crypto.createHash('sha256').update(text).digest('hex').slice(0,16)
  const labels={app:'naranui',project:hash(root.toLowerCase())}
  const next=new Core({exe,home,session:'naranui-'+hash(home.toLowerCase()).slice(0,8),labels})
  try{
    fs.mkdirSync(home,{recursive:true})
    const file=join(home,'bridge.key')
    // Published whole: a second window starting now sees either no key or all of it.
    const draft=file+'.'+process.pid
    fs.writeFileSync(draft,crypto.randomBytes(32).toString('hex'))
    try{fs.linkSync(draft,file)}catch(e){if(e.code!=='EEXIST')throw e}finally{fs.unlinkSync(draft)}
    const secret=fs.readFileSync(file,'utf8')
    if(!/^[a-f0-9]{64}$/.test(secret))throw Error('통신 키 파일이 손상됐습니다: '+file)
    const sign=text=>crypto.createHmac('sha256',secret).update(text).digest('hex')
    await next.connect()
    // Terminals outlive the window, so the pipe and keys they hold must be the same next time.
    // Each window owns one slot under the project it started with; the pipe is the lock. Slots with terminals left come first.
    // Without a chosen folder, kept terminals of any project come back first: nothing else would show that they still run.
    const live=await next.list(chosen?labels:{app:labels.app})
    const scopes=new Set([...live.map(t=>t.labels.project+'/'+t.labels.slot),...[...Array(12).keys()].map(n=>labels.project+'/'+n)])
    for(const scope of scopes){
      const [owner,slot]=scope.split('/')
      const pipe='\\\\.\\pipe\\naranui-'+sign(scope).slice(0,32)
      const server=await listen(pipe)
      if(!server)continue
      next.labels={...labels,project:owner,slot}
      const mine=live.filter(t=>t.labels.project===owner&&t.labels.slot===slot)
      restored=mine.map(t=>Number(t.labels.n)).filter(n=>Number.isSafeInteger(n)&&n>0).sort((a,b)=>a-b)
      dirs=Object.fromEntries(mine.map(t=>[t.labels.n,t.labels.dir]))
      core=next
      mail=join(home,`history-${owner}-${slot}.json`)
      core.temporary=testing&&!kept
      core.on('status',s=>{const peer=broker.peers.get('n'+s.number);if(peer?.shell===s)broker.report(peer,s.status)})
      // A replaced stream may show another screen: whatever was pasted before must not get its Enter.
      for(const event of ['attached','detached'])core.on(event,s=>{
        const peer=broker.peers.get('n'+s.number)
        if(peer?.shell===s){peer.ready=false;peer.revision++}
      })
      core.on('down',()=>{
        for(const [id,shell] of shells){
          const peer=broker.peers.get('n'+id)
          if(peer){peer.ready=false;peer.revision++;broadcast({...broker.info(peer),offline:true})}
          if(!shell.ended)send(id,'\r\n[연결이 끊겼습니다. 다시 연결하는 중입니다.]')
        }
      })
      return {server,pipe,key:id=>sign(scope+'/'+id)}
    }
    throw Error('열린 창이 너무 많습니다.')
  }catch(error){
    coreError=error.message
    next.closing=true
    next.child?.kill()
  }
}
let started
const ready=new Promise(resolve=>{started=resolve})
function broadcast(info){
  if(win&&!win.isDestroyed())win.webContents.send('peer',info)
}
// Written only when the user keeps the terminals. Read once and removed: after a crash an old copy would send its messages again.
function loadMail(){
  if(!mail||!fs.existsSync(mail))return
  try{
    const data=JSON.parse(fs.readFileSync(mail,'utf8'))
    fs.unlinkSync(mail)
    broker.restore(data,restored.map(n=>'n'+n))
    cwds=data.cwds||{}
    activeTab=data.activeTab
    if(!chosen&&restored.length){
      const prior=data.root||cwds[activeTab]||cwds[restored[0]]
      if(usable(prior))root=prior
    }
    // A new tab must not take the address of an ended one that the history still names.
    last=Math.max(0,...broker.history.flatMap(m=>[m.src,m.dst]).map(id=>Number(id.slice(1))||0))
  }catch(error){console.error(error)}
}
ipcMain.handle('clip',(e,text)=>{
  if(!win||e.senderFrame!==win.webContents.mainFrame)throw Error('workspace only')
  return typeof text==='string'?clipboard.writeText(text):clipboard.readText()
})
let verifySeq=0
const verifyWaiters=new Map()
ipcMain.on('verify-result',(e,token,verdict)=>{
  if(!win||e.senderFrame!==win.webContents.mainFrame)return
  const resolve=verifyWaiters.get(token)
  if(resolve){verifyWaiters.delete(token);resolve(verdict)}
})
function verifySubmit(peerId,probe){
  if(!win||win.isDestroyed())return Promise.resolve('unknown')
  const id=Number(String(peerId).slice(1))
  if(!Number.isSafeInteger(id)||id<1)return Promise.resolve('unknown')
  const token=++verifySeq
  return new Promise(resolve=>{
    const timer=setTimeout(()=>{verifyWaiters.delete(token);resolve('unknown')},900)
    verifyWaiters.set(token,verdict=>{clearTimeout(timer);resolve(verdict)})
    win.webContents.send('verify-submit',{token,id,probe})
  })
}
ipcMain.handle('messages',async(e,op,a,b)=>{
  if(!win||e.senderFrame!==win.webContents.mainFrame)throw Error('workspace only')
  await ready
  if(op==='toggle'&&typeof a==='boolean')broker.enabled=prefs.a2a=a
  if(op==='theme'&&['dark','light'].includes(a)){
    prefs.theme=a
    if(process.platform==='win32')win.setTitleBarOverlay(overlay(a))
  }
  if(op==='town'&&typeof a==='boolean')prefs.town=a
  if(op==='view'&&['bubble','stream'].includes(a))prefs.view=a
  if(op==='turnLimit'){broker.setTurnLimit(a);prefs.turnLimit=broker.turnLimit}
  if(op==='turnAutoReset'&&typeof a==='boolean'){broker.setTurnAutoReset(a);prefs.turnAutoReset=broker.turnAutoReset}
  if(op==='turnReset')broker.resetTurns()
  if(op==='turnExtend')broker.extendTurns(a)
  if(op==='compactPct'){broker.setCompactPct(a);prefs.compactPct=broker.compactPct}
  if(op==='cancel')broker.cancelMessage(a,b)
  if(op==='resend'){
    const orig=broker.history.find(m=>m.src===a&&String(m.seq)===String(b))
    const display=orig?broker.presentation.get(orig)?.display||orig.wire:''
    if(orig&&display)await broker.deliver('human',orig.dst,display)
  }
  if(['toggle','theme','town','view','turnLimit','turnAutoReset','compactPct'].includes(op))savePrefs()
  return {...broker.snapshot(),theme:prefs.theme,view:prefs.view,town:prefs.town}
})
function send(...args){
  if(win && !win.isDestroyed()) win.webContents.send('output', ...args)
}
ipcMain.on('shell',(e,op,id,a,b)=>{
  if(!win || e.senderFrame!==win.webContents.mainFrame || !Number.isSafeInteger(id)||id<1) return
  const shell=shells.get(id)
  if(op==='open' && !shell && shells.size<12){
    try{
      const own={...broker.register(id),...PROMPTS,TERM:'xterm-256color'}
      const pathKey=Object.keys(process.env).find(k=>k.toLowerCase()==='path')||'Path'
      own[pathKey]=join(__dirname,'bridge')+';'+process.env[pathKey]
      const dir=usable(b)?b:root // the project this terminal was opened in
      const args=['-NoLogo','-NoProfile'],cwd=usable(a)?a:dir
      const opening=broker.peers.get('n'+id)
      opening.boundary=dir
      opening.cwd=cwd
      opening.kept=restored.includes(id)
      workflow.applyDefaults(opening,projects.defaults(cwd,dir))
      const proc=core?core.open(id,{argv:[powershell(),...args,'-NoExit','-Command',CLEAN+';'+HOOK],cwd,env:own,dir}):
        pty.spawn(powershell(),[...args,'-NoExit','-Command',HOOK],{cwd,cols:80,rows:24,env:{...process.env,...own}})
      shells.set(id,proc)
      broker.peers.get('n'+id).shell=proc
      broker.notify(broker.peers.get('n'+id))
      proc.onData(text=>send(id,text))
      proc.onExit(({exitCode,reason='exited'})=>{
        if(shells.get(id)!==proc)return
        shells.delete(id);broker.peers.delete('n'+id)
        send(id,reason==='exited'?'':`\r\n[${lost[reason]||reason}]`,exitCode===0&&reason==='exited'?'normal':'error')
      })
    }catch(error){broker.peers.delete('n'+id);send(id,String(error),'error')}
  }
  if(op==='close'){tabNotes.get(id)?.close();tabNotes.delete(id)}
  if(op==='alert'&&['needs','error'].includes(a)&&typeof b==='string')return tabAlert(id,a,b.slice(0,60))
  if(!shell)return
  const peer=broker.peers.get('n'+id)
  if(op==='level'&&workflow.levels.includes(a)){
    peer.levelPinned=true
    workflow.setLevel(peer,a)
    broker.refreshCompactFlag(peer)
    broker.notify(peer)
    if(peer.ready)broker.flush(peer)
  }
  if(op==='mode'&&typeof a==='boolean')broker.command(peer,'mode',[a?'on':'off'])
  if(op==='guide'&&workflow.requestGuide(peer)){
    broker.update({...broker.info(peer),probe:true})
    broker.flush(peer)
  }
  if(op==='compact')broker.requestCompact(peer)
  if(op==='context')broker.setContext(peer,a,b)
  if(op==='quota')broker.noteQuotaError(peer)
  if(op==='humanSubmit')broker.noteHumanSubmit()
  if(op==='state'&&states.includes(a)){
    peer.state=a
    if(a==='done')broker.leave(peer)
    // Done becomes Idle when the user looks at the tab. The prompt is still just as ready.
    if(!['idle','done'].includes(a))peer.ready=false
  }
  if(op==='active')activeTab=id
  if(op==='defaults'||op==='cwd'&&usable(a)){
    if(op==='cwd'){peer.cwd=a;peer.step=null}
    if(op==='defaults')peer.modePinned=peer.levelPinned=false
    if(op==='defaults'||!peer.agent){
      workflow.applyDefaults(peer,projects.defaults(peer.cwd,peer.boundary))
      broker.notify(peer)
      if(op==='defaults')broker.flush(peer)
    }
  }
  if(op==='gate'&&typeof a==='string')peer.gate=a
  if(op==='menu'){peer.ready=false;peer.menus++}
  if(op==='ack'&&peer.override==='done'){peer.override='';peer.state='idle';broker.notify(peer)}
  if(op==='ready'){
    peer.ready=!!a&&peer.agent===a
    if(peer.ready)broker.flush(peer)
  }
  if(op==='input'){peer.ready=false;peer.gate='editing';peer.revision++;peer.sent=null}
  if(op==='touch')peer.revision++
  if(op==='used'){peer.used=true;workflow.skip(peer);broker.notify(peer)}
  if(op==='write' && typeof a==='string') shell.write(a)
  if(op==='size' && [a,b].every(v=>Number.isInteger(v)&&v>=2&&v<=2000))shell.resize(a,b)
  if(op==='close'){shells.delete(id);broker.peers.delete('n'+id);end(shell)}
})
// Whatever asks the app to quit, wait until 'closed' below has settled the terminals.
app.on('window-all-closed',()=>{})
app.on('will-quit',e=>{if(win)e.preventDefault()})
app.whenReady().then(()=>{
  const dir=process.argv.find(s=>s.startsWith('--project='))?.slice(10)
  try{if(dir&&fs.statSync(dir).isDirectory()){root=resolve(dir);chosen=true}}catch{}
  settings=join(app.getPath('userData'),'naranui-settings.json')
  if(!testing){
    try{
      const saved=JSON.parse(fs.readFileSync(settings,'utf8'))
      if(saved.theme==='light')prefs.theme='light'
      prefs.a2a=saved.a2a!==false
      if(saved.view==='stream')prefs.view='stream'
      prefs.town=saved.town!==false
      prefs.place=saved.place
      if(Number.isInteger(saved.turnLimit)&&saved.turnLimit>=0&&saved.turnLimit<=50)prefs.turnLimit=saved.turnLimit
      prefs.turnAutoReset=saved.turnAutoReset!==false
      if(Number.isInteger(saved.compactPct)&&saved.compactPct>=0&&saved.compactPct<=90)prefs.compactPct=saved.compactPct
    }catch{}
  }
  // The window opens while the core starts; the first terminal waits for it.
  startCore().then(link=>{
    broker=new Broker(broadcast,prefs.a2a,{...link,turnLimit:testing?0:prefs.turnLimit,turnAutoReset:prefs.turnAutoReset,compactPct:prefs.compactPct,verifySubmit})
    loadMail();started()
  })
  session.defaultSession.setPermissionRequestHandler((_w,permission,cb)=>cb(false))
  // A hidden window delays terminal parsing by ~1s, longer than the 350ms menu check in broker flush().
  win=new BrowserWindow({
    ...(process.platform==='win32'?{titleBarStyle:'hidden',titleBarOverlay:overlay(prefs.theme)}:{}),
    width:1450,height:950,minWidth:800,minHeight:540,backgroundColor:'#0a0c17',show:!process.argv.includes('--test-hidden'),
    webPreferences:{backgroundThrottling:false,preload:join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}})
  win.removeMenu()
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  win.webContents.on('before-input-event',(e,input)=>{
    if(input.type==='keyDown'&&input.control&&input.code==='Tab'){
      e.preventDefault();win.webContents.send('cycle',input.shift?-1:1)
    }
    if(input.type==='keyDown' && input.control && input.shift && input.code==='KeyG'){
      e.preventDefault();win.webContents.send('toggle')
    }
  })
  let asking=false,confirmed=false
  // The page asks, in the look of the app. Windows asks instead if the page does not take the question at once or hangs with it, so the window always closes.
  const ask=question=>new Promise(resolve=>{
    const web=win.webContents,{buttons,notes,message,detail}=question
    const stop=()=>{
      clearTimeout(timer);ipcMain.off('answer',hear)
      for(const event of ['render-process-gone','unresponsive'])web.off(event,plain)
    }
    const hear=(e,choice)=>{
      if(e.senderFrame!==web.mainFrame)return
      if(choice==='shown')return clearTimeout(timer)
      stop();resolve(buttons[choice]?choice:0)
    }
    const plain=()=>{
      stop();web.send('ask',null)
      resolve(dialog.showMessageBox(win,{type:'warning',defaultId:0,cancelId:0,noLink:true,buttons,message,
        detail:[detail,...buttons.map((name,i)=>notes[i]&&name+' · '+notes[i])].filter(Boolean).join('\n')}).then(r=>r.response))
    }
    const timer=setTimeout(plain,2000)
    ipcMain.on('answer',hear)
    for(const event of ['render-process-gone','unresponsive'])web.on(event,plain)
    if(win.isMinimized())win.restore()
    if(win.isVisible())win.focus()
    web.send('ask',question)
  })
  async function leave(){
    await ready
    const peers=[...broker.peers.values()]
    const working=peers.filter(p=>[p.state,p.override].some(s=>['running','needs'].includes(s))||
      p.state==='starting'&&restored.includes(Number(p.id.slice(1)))).length
    const agents=core?peers.filter(p=>p.auto).length:0
    const choice=!working&&!agents&&!(core&&shells.size)?1:await ask({
      buttons:core?['취소','모두 종료','유지하고 닫기']:['취소','종료'],
      message:working?`작업 중인 터미널 ${working}개가 있습니다.`:agents?`에이전트가 열린 터미널 ${agents}개가 있습니다.`:`터미널 ${shells.size}개를 다음 실행에 이어서 사용할까요?`,
      notes:core?['','실행 중인 작업과 에이전트 대화가 끝납니다.','계속 실행되고, 앱을 다시 열 때 전송 기록과 함께 이어집니다.']:['','실행 중인 작업이 모두 끝납니다.'],
      detail:core?'이 창의 모든 프로젝트에 적용됩니다.':''})
    if(!choice)return
    keep=choice===2
    if(choice===1||core?.temporary)for(const shell of shells.values())end(shell)
    // Closed tabs may still be ending as well. Leave only when that is confirmed, or the user accepts the risk.
    await Promise.race([Promise.all(ending.values()),new Promise(resolve=>setTimeout(resolve,8000))])
    if(ending.size&&!await ask({buttons:['취소','그대로 닫기'],message:`터미널 ${ending.size}개의 종료를 확인하지 못했습니다.`,
      notes:['','작업이 계속 실행될 수 있고, 앱을 다시 열 때 나타납니다.'],
      detail:'취소하면 Herdr Core에 다시 연결되는 대로 종료합니다.'}))return
    confirmed=true
    win.close()
  }
  win.on('close',e=>{
    if(confirmed)return
    e.preventDefault()
    if(asking)return
    asking=true
    leave().catch(error=>console.error(error)).finally(()=>{asking=false})
  })
  win.on('closed',async()=>{
    await ready
    if(!core)for(const shell of shells.values())shell.kill()
    if(keep&&mail)try{fs.writeFileSync(mail,JSON.stringify({...broker.dump(),root,activeTab,cwds:Object.fromEntries([...broker.peers.values()].map(p=>[p.id.slice(1),p.cwd]))}))}catch(error){console.error(error)}
    shells.clear();broker.close()
    await Promise.race([core?.close(),new Promise(resolve=>setTimeout(resolve,3000))])
    app.exit()
  })
  win.loadFile(join(__dirname,'index.html'))
})
