// Herdr Core backend: keep, crash, reconnect, status reports, isolation and fallback. Uses its own core and state.
const {_electron}=require('playwright-core')
const {execFileSync}=require('node:child_process')
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const {Core}=require('../workspace/core.cjs')
const base=path.resolve(__dirname,'..'),exe=path.join(base,'vendor/herdr-core/herdr-core.exe')
const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'nara-keep-'))
const sleep=ms=>new Promise(done=>setTimeout(done,ms))
const until=async(what,fn,ms=15000)=>{
  for(const end=Date.now()+ms;;){
    const value=await fn()
    if(value)return value
    if(Date.now()>end)throw Error('timed out: '+what)
    await sleep(100)
  }
}
const homes=[]
function place(name){
  const at={cwd:path.join(dir,name,'project'),home:path.join(dir,name,'home')}
  fs.mkdirSync(at.cwd,{recursive:true})
  fs.copyFileSync(path.join(dir,'claude.exe'),path.join(at.cwd,'claude.exe'))
  homes.push(at.home)
  return at
}
async function open({cwd,home,env}){
  const app=await _electron.launch({executablePath:require('electron'),timeout:20000,args:[base,'--test-hidden',...cwd?['--project='+cwd]:[]],
    env:{...process.env,NARANUI_BACKEND:'core',NARANUI_CORE_HOME:home,NARA_CANARY:'canary-9b1f',...env}})
  const main=await app.evaluate(()=>process.pid)
  const p=await app.firstWindow()
  p.setDefaultTimeout(15000)
  await p.waitForSelector('[data-tab],#launcher[open]')
  const t={app,p,main,
    text:id=>p.evaluate(id=>{const b=sessions.get(id)?.term.buffer.active;return b?Array.from({length:b.length},(_,i)=>b.getLine(i).translateToString(true)).join('\n'):''},id),
    state:(id,v)=>p.waitForSelector(`[data-tab="${id}"][data-status=${v}]`),
    type:async(id,text)=>{await p.evaluate(id=>select(id),id);await p.keyboard.type(text);await p.keyboard.press('Enter')},
    has:(id,text)=>until(`"${text}" in n${id}`,async()=>(await t.text(id)).includes(text)),
    // response: 1 ends every terminal, 2 keeps them.
    quit:async response=>{
      const gone=new Promise(done=>app.process().once('exit',done))
      await app.evaluate(({dialog,BrowserWindow},response)=>{
        dialog.showMessageBox=async()=>({response});BrowserWindow.getAllWindows()[0].close()
      },response).catch(()=>{})
      await gone
    }}
  return t
}
// Opens tab 2 and keeps the app's core object reachable for a test.
async function second(t){
  await t.app.evaluate((_,file)=>{
    const {Core}=process.getBuiltinModule('module').createRequire(file)('./core.cjs')
    const open=Core.prototype.open
    Core.prototype.open=function(...args){globalThis.theCore=this;return open.apply(this,args)}
  },path.join(base,'workspace','main.cjs'))
  await t.p.click('.add');await t.state(2,'idle')
}
const core=home=>new Core({exe,home,session:'naranui-'+require('node:crypto').createHash('sha256').update(home.toLowerCase()).digest('hex').slice(0,8),labels:{app:'naranui'}})
async function look(home){const c=core(home);await c.connect();const list=await c.list();return {list,c}}
const alive=pid=>{try{process.kill(pid,0);return true}catch{return false}}

const cases={
  async 'kept terminals return without choosing the project'(){
    const at=place('any'),other=path.join(at.cwd,'other')
    fs.mkdirSync(other)
    let t=await open(at)
    await t.state(1,'idle')
    await t.type(1,`cd '${other}'`)
    await until('the new folder',()=>t.p.evaluate(dir=>sessions.get(1).cwd===dir,other))
    await t.type(1,'Start-Sleep 90')
    await t.state(1,'running')
    await t.quit(2)
    t=await open({home:at.home})
    assert.deepEqual(await t.p.evaluate(()=>[...sessions].map(([id,s])=>[id,s.cwd])),[[1,other]])
    await t.state(1,'running')
    // No other detached terminal exists, so another window starts at the chooser.
    const u=await open({home:at.home})
    assert.equal(await u.p.evaluate(()=>sessions.size),0)
    assert.ok(await u.p.isVisible('#launcher'))
    await u.quit(1);await t.quit(1)
  },
  async 'projects return separately, also after a crash'(){
    const at=place('spaces'),other=path.join(at.cwd,'다른 것')
    fs.mkdirSync(other)
    const shape=t=>t.p.evaluate(()=>{enter(space);return [spaces.map(s=>[s.dir,leaves(s.root).flatMap(g=>g.ids)]),focus]})
    let t=await open(at)
    await t.state(1,'idle')
    await t.p.evaluate(dir=>{openSpace(dir);add()},other)
    await t.state(2,'idle')
    await t.p.click('.add');await t.state(3,'idle')
    await t.type(3,'cd ..; Start-Sleep 90') // the project stays the one it was opened in
    await t.state(3,'running')
    const was=await shape(t)
    assert.deepEqual(was,[[[at.cwd,[1]],[other,[2,3]]],3])
    await t.quit(2)
    t=await open({home:at.home})
    assert.deepEqual(await shape(t),was)
    process.kill(t.main)
    await sleep(1500)
    t=await open({home:at.home})
    try{assert.deepEqual((await shape(t))[0],was[0])}finally{await t.quit(1)}
  },
  async 'keep, restore, message, end'(){
    const at=place('keep')
    let t=await open(at),pid
    try{
      await t.state(1,'idle')
      await t.type(1,'echo ("한글"+" 유지 🎵"); "ENV:"+@(gci env: | ? Name -match "^(HC_|XDG_)").Count+":"+$env:NARA_CANARY+":"')
      await t.has(1,'한글 유지 🎵')
      await t.has(1,'ENV:0::') // no core variables and nothing of the app's own environment
      await require('./settings.cjs')(t.p,'#workflow') // Test ordinary messages without an L2 greeting.
      await t.type(1,'.\\claude.exe')
      await t.p.waitForFunction(()=>sessions.get(1).ready)
      await t.p.click('.add');await t.state(2,'idle')
    }finally{await t.quit(2)}
    const {list,c}=await look(at.home)
    assert.deepEqual(list.map(x=>x.labels.n).sort(),['1','2'])
    pid=list.map(x=>x.pid)
    await c.close()
    const files=fs.readdirSync(at.home,{recursive:true}).filter(f=>f.endsWith('.json')).map(f=>fs.readFileSync(path.join(at.home,f),'utf8'))
    assert(files.length&&!files.join().includes('canary-9b1f'),'the app environment must not reach the disk')
    t=await open(at)
    try{
      await t.has(1,'한글 유지 🎵')
      await t.p.waitForFunction(()=>sessions.get(1).auto==='Claude'&&sessions.get(1).ready)
      await t.state(2,'idle')
      await t.type(2,'nara send n1 "work please"') // the key from before the restart still works
      await t.has(2,'"started":true')
      await t.has(1,'got:')
      assert.equal((await t.text(1)).match(/got:/g).length,1)
    }finally{await t.quit(1)}
    await until('programs to end',()=>pid.every(id=>!alive(id)))
  },
  async 'crash and lost connection'(){
    const at=place('crash')
    let t=await open(at)
    await t.state(1,'idle')
    await t.type(1,'$x=41; echo ("be"+"fore")')
    await t.has(1,'before')
    process.kill(t.main)
    await sleep(1500)
    t=await open(at)
    try{
      await t.has(1,'before')
      await t.state(1,'idle')
      await t.type(1,'echo ("sum"+($x+1))')
      await t.has(1,'sum42')
      const relay=JSON.parse(execFileSync('powershell.exe',['-NoProfile','-Command',
        `ConvertTo-Json @(Get-CimInstance Win32_Process -Filter "ParentProcessId=${t.main} and name='herdr-core.exe'" | % ProcessId)`],{windowsHide:true}))
      assert.equal(relay.length,1)
      process.kill(relay[0])
      await t.has(1,'다시 연결하는 중')
      await until('repaint',async()=>{const s=await t.text(1);return s.includes('sum42')&&!s.includes('다시 연결하는 중')})
      await t.type(1,'echo ("sum"+($x+2))')
      await t.has(1,'sum43')
      const {list,c}=await look(at.home)
      assert.equal(list.length,1)
      await c.close()
      await t.type(1,'exit') // the last terminal leads back to the start screen
      await t.p.locator('#launcher').waitFor()
    }finally{await t.quit()}
  },
  // Each terminal of this case runs an agent that writes down what it is told.
  async 'opening instructions only for a new conversation'(){
    const at=place('greet'),log=name=>{try{return fs.readFileSync(path.join(at.cwd,name+'.log'),'utf8')}catch{return ''}}
    fs.writeFileSync(path.join(at.cwd,'mock.cs'),`
using System;
public class Mock {
  public static void Main(string[] args){
    string mode=args.Length>0?args[0].Trim('-'):"fresh";
    if(mode=="menu"){ Console.WriteLine("Do you want to allow access?"); Console.ReadLine(); Console.Clear(); }
    if(mode=="ask"){ Console.WriteLine("esc to interrupt"); System.Threading.Thread.Sleep(1800); Console.Clear(); }
    Console.Write(mode=="draft"?"> x":"> ");
    for(string s;(s=Console.ReadLine())!=null;){
      System.IO.File.AppendAllText(mode+".log",s+"\\n");
      Console.Clear(); Console.Write("> ");
    }
  }
}`)
    execFileSync('powershell.exe',['-NoProfile','-Command','Remove-Item claude.exe; Add-Type -Path mock.cs -OutputAssembly claude.exe -OutputType ConsoleApplication'],{cwd:at.cwd,windowsHide:true})
    const key=Object.keys(process.env).find(k=>k.toLowerCase()==='path')
    at.env={[key]:at.cwd+';'+process.env[key]}
    let t=await open(at)
    const notice=(id,v)=>until(v+' for n'+id,()=>t.p.evaluate(([id,v])=>sessions.get(id).notice===v,[id,v]))
    const ready=id=>t.p.waitForFunction(id=>sessions.get(id).ready,id)
    const names=['fresh','resume','ask','draft','menu']
    try{
      for(let id=1;id<=names.length;id++){
        if(id>1)await t.p.click('.add')
        await t.state(id,'idle')
        await t.type(id,'claude'+(id>1?(id===2?' --':' ')+names[id-1]:''))
      }
      await t.p.waitForFunction(()=>sessions.get(4).auto==='Claude')
      await t.type(4,'hello')
      await t.state(5,'needs')
      await t.type(5,'yes')
      await until('the instructions',()=>log('fresh').includes('NARANUI ON')&&log('menu').includes('NARANUI ON'))
      for(const id of [2,3,4]){await ready(id);await notice(id,'skipped')}
      await sleep(1500) // longer than the app waits at an empty prompt
      assert.deepEqual([log('resume'),log('ask'),log('draft').trim()],['','','hello'])
      // The switch still sends them on request.
      await t.p.evaluate(()=>select(2))
      const press=()=>require('./settings.cjs')(t.p,'#workflow')
      await press();await t.p.waitForFunction(()=>sessions.get(2).mode===false)
      await press()
      await until('the requested instructions',()=>log('resume').includes('NARANUI ON'))
    }finally{process.kill(t.main)}
    // After a crash nothing tells what the agents were told before. They are left alone.
    const before=names.map(log)
    await sleep(1500)
    t=await open(at)
    try{
      for(let id=1;id<=names.length;id++)await notice(id,'skipped')
      await t.p.evaluate(()=>select(1))
      await sleep(2500)
      assert.deepEqual(names.map(log),before)
    }finally{await t.quit(1)}
  },
  async 'reported status'(){
    const at=place('status')
    const t=await open(at)
    try{
      await t.state(1,'idle')
      await require('./settings.cjs')(t.p,'#workflow') // Test ordinary messages without an L2 greeting.
      await t.type(1,'.\\claude.exe')
      await t.p.waitForFunction(()=>sessions.get(1).ready)
      await t.p.click('.add');await t.state(2,'idle')
      // The mock then shows an empty prompt while it reports blocked. The screen alone would let a message in.
      // "trust" reports it as a separate record, as Codex does.
      for(const [ask,tag] of [['block','A'],['trust','B']]){
        await t.p.waitForFunction(()=>sessions.get(1).ready)
        await t.type(1,ask)
        await t.state(1,'needs')
        await t.type(2,`cls; nara send n1 "must wait ${tag}"`)
        await t.has(2,'"queued"')
        await sleep(2500)
        assert(!(await t.text(1)).includes('must wait '+tag))
        await t.type(1,'open')
        await t.has(1,'must wait '+tag)
      }
      // Korean being composed is not in the terminal yet. It must hold a message as well.
      await t.p.waitForFunction(()=>sessions.get(1).ready)
      const compose=type=>t.p.evaluate(type=>sessions.get(1).term.textarea.dispatchEvent(new CompositionEvent(type,{data:''})),type)
      await compose('compositionstart')
      await t.type(2,'cls; nara send n1 "while composing"')
      await t.has(2,'"queued"')
      await sleep(1500)
      assert(!(await t.text(1)).includes('while composing'))
      await compose('compositionend')
      await t.has(1,'while composing')
      // No report of work: submitted, but whether it began stays unknown.
      await t.p.waitForFunction(()=>sessions.get(1).ready)
      await t.type(2,'cls; nara send n1 quiet')
      await t.has(2,'"started":null')
      await t.type(1,'fail')
      await t.state(1,'error')
    }finally{await t.quit(1)}
  },
  async 'restored job is not closed silently'(){
    const at=place('job')
    let t=await open(at)
    await t.state(1,'idle')
    await t.type(1,'echo ("job"+"on"); Start-Sleep 60')
    await t.has(1,'jobon')
    await t.quit(2)
    for(const wait of [false,true]){
      t=await open(at)
      if(!wait){
        // The repaint stops for a moment right after the old prompt.
        await t.p.evaluate(()=>new Promise(done=>{const s=sessions.get(1);s.repaint=true;s.term.write('\x1bcPS C:\\work>',done)}))
        assert.equal(await t.p.evaluate(()=>sessions.get(1).status),'starting')
        // Take it away again, as the rest of the repaint would.
        await t.p.evaluate(()=>new Promise(done=>sessions.get(1).term.write('\x1bcjobon\r\n',done)))
      }
      if(wait)await t.state(1,'running')
      await t.app.evaluate(({dialog,BrowserWindow})=>{
        globalThis.asked=0;dialog.showMessageBox=async()=>{asked++;return {response:0}}
        BrowserWindow.getAllWindows()[0].close()
      })
      await until('the question',()=>t.app.evaluate(()=>asked),4000)
      await t.quit(wait?1:2)
    }
  },
  async 'Enter before the echo'(){
    const at=place('echo')
    const t=await open(at)
    try{
      await t.state(1,'idle')
      // As on a busy computer: Enter was seen, but the row still shows only the prompt.
      await t.p.evaluate(()=>{
        const s=sessions.get(1),b=s.term.buffer.active
        s.commandRow=b.baseY+b.cursorY+1;s.entered=Date.now()
        status(1,'running');s.term.write('\x1b[0m')
      })
      assert.equal(await t.p.evaluate(()=>new Promise(done=>setTimeout(()=>done(sessions.get(1).status),200))),'running')
      await t.state(1,'done')
    }finally{await t.quit(1)}
  },
  async 'ending while disconnected'(){
    const at=place('offline')
    const t=await open(at)
    await t.state(1,'idle')
    await second(t)
    const {list,c}=await look(at.home)
    await c.close()
    // Close one tab and the window while the connection is down: both programs must really end.
    await t.app.evaluate(()=>{
      const connect=theCore.connect.bind(theCore)
      theCore.connect=async()=>{await new Promise(done=>setTimeout(done,2500));return connect()}
      theCore.child.kill()
    })
    await t.has(2,'다시 연결하는 중')
    await t.p.evaluate(()=>disposeTab(1))
    await t.quit(1)
    await until('both programs to end',()=>list.length===2&&list.every(x=>!alive(x.pid)),3000)
  },
  async 'a change between paste and Enter'(){
    const at=place('gap')
    const t=await open(at)
    try{
      await t.state(1,'idle')
      await require('./settings.cjs')(t.p,'#workflow') // Test ordinary messages without an L2 greeting.
      await t.type(1,'.\\claude.exe')
      await second(t)
      for(const [i,change] of ['blocked','stream'].entries()){
        await t.p.waitForFunction(()=>sessions.get(1).ready)
        await t.app.evaluate((_,change)=>{
          globalThis.enters=0
          const core=theCore
          const s=[...core.sessions].find(s=>s.number===1)
          delete s.write
          const write=s.write.bind(s)
          s.write=text=>{
            if(text==='\r')enters++
            // The state is normal again long before the Enter is due.
            if(text.startsWith('\x1b[200~'))setTimeout(()=>{
              if(change==='blocked')for(const v of ['blocked','idle']){s.status=v;core.emit('status',s)}
              else{core.emit('detached',s);core.emit('attached',s)}
            },100)
            return write(text)
          }
        },change)
        await t.type(2,'cls; nara send n1 gap'+i)
        await t.has(2,'"delivery":"draft"')
        assert.equal(await t.app.evaluate(()=>enters),0,change)
        await t.type(1,'') // the user submits what was left in the prompt
      }
    }finally{await t.quit(1)}
  },
  async 'looking at a tab does not block it'(){
    const at=place('look')
    const t=await open(at)
    try{
      await t.state(1,'idle')
      await require('./settings.cjs')(t.p,'#workflow') // Test ordinary messages without an L2 greeting.
      await t.type(1,'.\\claude.exe')
      await t.p.waitForFunction(()=>sessions.get(1).ready)
      await second(t)
      await t.type(2,'cls; nara send n1 "work one"')
      await t.state(1,'done')
      await t.p.waitForFunction(()=>sessions.get(1).ready)
      await t.p.click('[data-tab="1"] .select') // seen: Done becomes Idle
      await t.state(1,'idle')
      await t.type(2,'cls; nara send n1 "work two"')
      await t.has(1,'work two')
      // Whatever else makes the two sides disagree, a waiting message must sort it out.
      await t.p.waitForFunction(()=>sessions.get(1).ready)
      await t.p.evaluate(()=>host.shell('ready',1,0))
      await t.type(2,'cls; nara send n1 "work three"')
      await t.has(1,'work three')
    }finally{await t.quit(1)}
  },
  async 'history stays with kept terminals'(){
    const at=place('mail')
    let t=await open(at)
    const history=()=>t.p.evaluate(()=>host.messages().then(d=>d.history))
    await t.state(1,'idle')
    await second(t)
    await t.type(2,'nara send n1 "remember me"')
    await until('the message',async()=>(await history()).length===1)
    await t.p.waitForFunction(()=>['done','idle'].includes(sessions.get(2).status))
    await t.quit(1)
    const files=()=>fs.readdirSync(at.home).filter(f=>f.startsWith('history-'))
    // Explicit termination must leave no history copy.
    assert.deepEqual(files(),[])

    t=await open(at)
    await t.state(1,'idle')
    await second(t)
    await t.type(2,'nara send n1 "still waiting"; Start-Sleep 90')
    await until('the message',async()=>(await history()).length===1)
    await t.state(2,'running')
    await t.quit(2)
    assert.equal(files().length,1)
    t=await open(at)
    const [kept]=await until('the kept history',async()=>{const h=await history();return h.length&&h})
    assert.deepEqual([kept.src,kept.dst,kept.display,kept.read],['n2','n1','still waiting',false])
    assert(kept.at>0&&kept.sender)
    assert.deepEqual(files(),[]) // read once
    await t.type(1,'cls; nara inbox')
    await t.has(1,'still waiting')
    await t.type(1,'cls; nara send n2 "next one"')
    await until('a second message',async()=>(await history()).length===2)
    await t.p.click('.add')
    assert.deepEqual(await t.p.evaluate(()=>[...sessions.keys()]),[1,2,3])
    // Kept, but every program is gone by the next start: the history stays readable and its addresses are not reused.
    await t.type(2,'Start-Sleep 90')
    await t.state(2,'running')
    await t.quit(2)
    const {list,c}=await look(at.home)
    for(const x of list)await c.call('terminal.kill',{terminal:x.address}).catch(()=>{}) // answers 'removed'
    await until('no terminals',async()=>!(await c.list()).length)
    c.closing=true;c.child.kill()
    t=await open(at)
    await t.p.waitForFunction(()=>sessions.size===1)
    assert.deepEqual(await t.p.evaluate(()=>[...sessions.keys()]),[3])
    assert.equal((await history()).length,2)
    await t.quit(1)
    assert.deepEqual(files(),[])
  },
  async 'two windows, one project'(){
    const at=place('slots')
    const a=await open(at)
    await a.state(1,'idle')
    const b=await open(at)
    await b.state(1,'idle')
    await a.type(1,'echo ("win"+"A")');await a.has(1,'winA')
    assert(!(await b.text(1)).includes('winA'))
    await b.quit(1)
    await a.type(1,'echo ("still"+"A")');await a.has(1,'stillA')
    await a.quit(1)
  },
  async 'fallback'(){
    const at=place('fallback')
    fs.writeFileSync(at.home,'not a folder')
    const t=await open(at)
    try{
      assert.match(await t.p.textContent('#folder'),/기본 터미널/)
      await t.state(1,'idle')
      await t.type(1,'echo ("nat"+"ive")');await t.has(1,'native')
    }finally{await t.quit(1)}
  },
  async 'incompatible core'(){
    fs.writeFileSync(path.join(dir,'connect'),`process.stdin.once('data',()=>console.log('{"id":1,"result":{"generation":2,"version":"9","framed":true,"methods":[],"features":[]}}'))`)
    const c=new Core({exe:process.execPath,home:dir})
    const cwd=process.cwd();process.chdir(dir)
    try{const wait=c.connect();process.chdir(cwd);await assert.rejects(wait,/not compatible/)}finally{process.chdir(cwd)}
  }
}
;(async()=>{
  fs.writeFileSync(path.join(dir,'mock.cs'),`
using System;
public class Mock {
  static void Report(string s){ Console.Write("\\x1b]7501;state="+s+":app=mock\\x07"); }
  static void Ask(string s){ Console.Write("\\x1b]7501;state="+s+":app=mock:kind=permission:id=startup/trust\\x07"); }
  public static void Main(){
    Console.InputEncoding=Console.OutputEncoding=System.Text.Encoding.UTF8;
    Report("idle");
    while(true){
      Console.WriteLine();
      Console.Write("\\u276f \\r\\n"+new string('\\u2500',30)+"\\x1b[1A\\r\\x1b[2C");
      string s=Console.ReadLine();
      Console.WriteLine();
      if(s.Contains("block")) Report("blocked");
      else if(s.Contains("trust")) Ask("blocked");
      else if(s.Contains("fail")) Report("error");
      else if(s.Contains("work")){ Report("working"); System.Threading.Thread.Sleep(1200); Report("idle"); }
      else { Ask("idle"); Report("idle"); }
      Console.WriteLine("got:"+s.Length);
    }
  }
}`)
  execFileSync('powershell.exe',['-NoProfile','-Command','Add-Type -Path mock.cs -OutputAssembly claude.exe -OutputType ConsoleApplication'],{cwd:dir,windowsHide:true})
  const only=process.argv[2]
  const names=Object.keys(cases).filter(n=>!only||n.includes(only))
  // Three at a time: each case runs its own app.
  await Promise.all([0,1,2].map(async()=>{
    for(let n;n=names.shift();)await cases[n]().then(()=>console.log('PASS '+n),e=>{process.exitCode=1;console.error('FAIL '+n,e)})
  }))
})().finally(async()=>{
  // End whatever a failed case left in these private cores.
  for(const home of homes)if(fs.existsSync(home)&&fs.statSync(home).isDirectory()){
    try{const {list,c}=await look(home);for(const x of list)await c.call('terminal.kill',{terminal:x.address}).catch(()=>{});await c.close()}catch(e){console.error('cleanup',e.message)}
  }
  await sleep(500)
  fs.rmSync(dir,{recursive:true,maxRetries:8,retryDelay:300})
  process.exit()
})
