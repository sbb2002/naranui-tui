const {app,BrowserWindow,ipcMain,session,dialog,Notification} = require('electron')
const {join,resolve,basename}=require('node:path')
if(process.platform==='win32')app.setAppUserModelId(process.execPath)
const pty=require('@lydell/node-pty')
const base=resolve(__dirname,'..')
let root=base
const project=require('./project.cjs')
ipcMain.handle('project',async(e,choose)=>{
  if(!win||e.senderFrame!==win.webContents.mainFrame)return
  if(!choose)return project(root)
  const {filePaths}=await dialog.showOpenDialog(win,{properties:['openDirectory']})
  if(!filePaths.length)return
  const dir=filePaths[0]
  if(!testing)fs.writeFileSync(join(app.getPath('userData'),'last-project.txt'),dir)
  // Leave current terminals running in their original window.
  require('node:child_process').spawn(process.execPath,[base,'--project='+dir],{
    cwd:base,detached:true,stdio:'ignore',windowsHide:true
  }).unref()
})
const tabNotes=new Map()
function tabAlert(id,status,name){
  if(!Notification.isSupported())return
  tabNotes.get(id)?.close()
  const note=new Notification({title:`${name} · ${status==='needs'?'확인 필요':'오류'}`,body:`${basename(root)} · n${id}`})
  tabNotes.set(id,note)
  note.on('click',()=>{
    if(!win||win.isDestroyed())return
    if(win.isMinimized())win.restore()
    win.show();win.focus()
    win.webContents.send('reveal',id)
  })
  note.show()
}
const shells=new Map()
const {Broker,states}=require('./bridge/broker.cjs')
const fs=require('node:fs')
const testing=process.argv.includes('--test-hidden')
let win,broker,settings
function broadcast(info){
  if(win&&!win.isDestroyed())win.webContents.send('peer',info)
}
ipcMain.handle('messages',async(e,op,a,b)=>{
  if(!win||e.senderFrame!==win.webContents.mainFrame)throw Error('workspace only')
  if(op==='toggle'&&typeof a==='boolean'){
    if(!testing)fs.writeFileSync(settings,JSON.stringify({a2a:a}))
    broker.enabled=a
  }
  return broker.snapshot()
})
function send(...args){
  if(win && !win.isDestroyed()) win.webContents.send('output', ...args)
}
ipcMain.on('shell',(e,op,id,a,b)=>{
  if(!win || e.senderFrame!==win.webContents.mainFrame || !Number.isSafeInteger(id)||id<1) return
  const shell=shells.get(id)
  if(op==='open' && !shell && shells.size<12){
    try{
      const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
      const env={...process.env,...broker.register(id),TERM:'xterm-256color'}
      const pathKey=Object.keys(env).find(k=>k.toLowerCase()==='path')||'Path'
      env[pathKey]=join(__dirname,'bridge')+';'+env[pathKey]
      const proc=pty.spawn(exe,['-NoLogo','-NoProfile'],{cwd:root,cols:80,rows:24,env})
      shells.set(id,proc)
      broker.peers.get('n'+id).shell=proc
      proc.onData(text=>send(id,text))
      proc.onExit(({exitCode})=>{
        if(shells.get(id)===proc){shells.delete(id);broker.peers.delete('n'+id);send(id,'',exitCode===0?'normal':'error')}
      })
    }catch(error){broker.peers.delete('n'+id);send(id,String(error),'error')}
  }
  if(op==='close'){tabNotes.get(id)?.close();tabNotes.delete(id)}
  if(op==='alert'&&['needs','error'].includes(a)&&typeof b==='string')return tabAlert(id,a,b.slice(0,60))
  if(!shell)return
  const peer=broker.peers.get('n'+id)
  if(op==='state'&&states.includes(a)){
    peer.state=a
    peer.ready=false
  }
  if(op==='menu'){peer.ready=false;peer.menus++}
  if(op==='ack'&&peer.override==='done'){peer.override='';peer.state='idle';broker.notify(peer)}
  if(op==='ready'){
    peer.ready=!!a&&peer.agent===a
    if(peer.ready)broker.flush(peer)
  }
  if(op==='input'){peer.ready=false;peer.revision++}
  if(op==='touch')peer.revision++
  if(op==='write' && typeof a==='string') shell.write(a)
  if(op==='size' && [a,b].every(v=>Number.isInteger(v)&&v>=2&&v<=2000))shell.resize(a,b)
  if(op==='close'){shells.delete(id);broker.peers.delete('n'+id);shell.kill()}
})
app.whenReady().then(()=>{
  const dir=process.argv.find(s=>s.startsWith('--project='))?.slice(10)
  try{
    const selected=dir||(!testing&&fs.readFileSync(join(app.getPath('userData'),'last-project.txt'),'utf8'))
    if(selected&&fs.statSync(selected).isDirectory())root=resolve(selected)
  }catch{}
  settings=join(app.getPath('userData'),'naranui-settings.json')
  let enabled=true
  if(!testing){
    try{enabled=JSON.parse(fs.readFileSync(settings,'utf8')).a2a!==false}catch{}
  }
  broker=new Broker(broadcast,enabled)
  session.defaultSession.setPermissionRequestHandler((_w,permission,cb)=>cb(false))
  // A hidden window delays terminal parsing by ~1s, longer than the 350ms menu check in broker flush().
  win=new BrowserWindow({width:1450,height:950,minWidth:800,minHeight:540,backgroundColor:'#13161e',show:!process.argv.includes('--test-hidden'),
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
  win.on('close',e=>{
    if(confirmed)return
    if(asking){e.preventDefault();return}
    const working=[...broker.peers.values()].filter(p=>[p.state,p.override].some(s=>['running','needs'].includes(s))).length
    if(!working)return
    e.preventDefault()
    asking=true
    dialog.showMessageBox(win,{type:'warning',buttons:['취소','종료'],defaultId:0,cancelId:0,noLink:true,
      message:`작업 중인 터미널 ${working}개가 있습니다.`,detail:'창을 닫으면 실행 중인 작업이 모두 끝납니다.'})
      .then(({response})=>{asking=false;if(response===1){confirmed=true;win.close()}},()=>{asking=false})
  })
  win.on('closed',()=>{for(const shell of shells.values())shell.kill();shells.clear();broker.close();app.quit()})
  win.loadFile(join(__dirname,'index.html'))
})
