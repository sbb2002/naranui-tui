const assert=require('node:assert/strict')
const {once}=require('node:events')
const {spawn,execFile}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path')
const {Broker}=require('../workspace/bridge/broker.cjs')
const {design}=require('../workspace/project.cjs')
const mode=require('../workspace/bridge/mode.cjs')
const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'nara-mode-'))
const broker=new Broker(()=>{})
clearInterval(broker.timer)
let agent
;(async()=>{
  await once(broker.server,'listening')
  const env={...process.env,...broker.register(1)}
  broker.register(2)
  const p=broker.peers.get('n1'),q=broker.peers.get('n2')
  const cli=async args=>{
    const {stdout}=await require('node:util').promisify(execFile)(process.execPath,
      [require.resolve('../workspace/bridge/client.cjs'),...args],{cwd:tmp,env,windowsHide:true})
    return JSON.parse(stdout)
  }
  assert.equal((await cli([])).mode,true)
  const hook=fs.readFileSync(path.resolve(__dirname,'../workspace/main.cjs'),'utf8').match(/^const HOOK='(.+)'$/m)[1]
  const bridge=path.resolve(__dirname,'../workspace/bridge')
  const shell=await require('node:util').promisify(execFile)('powershell.exe',
    ['-NoProfile','-Command',hook+'; /nara off; /nara on; /nara'],
    {cwd:bridge,env:{...env,[Object.keys(env).find(k=>k.toLowerCase()==='path')]:bridge+';'+process.env.Path},windowsHide:true})
  assert.equal(shell.stderr,'')
  assert.deepEqual(shell.stdout.trim().split(/\r?\n/).map(s=>JSON.parse(s).mode),[false,true,true])
  assert.equal((await cli(['off'])).mode,false)
  assert.equal(q.mode,true)
  await assert.rejects(cli(['on','extra']))
  assert.equal((await cli(['on'])).mode,true)
  const guides=path.resolve(__dirname,'../workspace/templates')
  const pipeline=JSON.parse(fs.readFileSync(path.join(guides,'design.md'),'utf8').match(/```json\s+([\s\S]+?)```/)[1])
  pipeline.nodes.a={...pipeline.nodes.search,id:'a'} // the example of the guide is a valid design
  assert.ok(pipeline.goal)
  assert.equal(pipeline.criteria[0].requireVerification,true)
  assert.ok(pipeline.criteria[0].steps.every(k=>pipeline.nodes[k]))
  fs.mkdirSync(path.join(tmp,'.dev'))
  const write=()=>fs.writeFileSync(path.join(tmp,'.dev','pipeline.json'),JSON.stringify(pipeline))
  write()
  assert.equal(design(tmp).pipeline.nodes.a.status,'planned')
  fs.writeFileSync(path.join(tmp,'walk.js'),'let speed=1')
  assert.equal((await cli(['sync','a','--file','walk.js'])).changed,true)
  assert.equal(design(tmp).pipeline.nodes.a.anchor,'@file')
  write()
  p.cwd=tmp
  assert.equal((await cli(['step','a'])).step.id,'a')
  assert.equal(q.step,undefined)
  await assert.rejects(cli(['step','unknown']))
  // Several blocks: the first is in work, the rest is assigned and stays so while the agent moves on.
  const steps=async(...ids)=>{const {step}=await cli(['step',...ids]);return [step.id,...step.next].join()}
  for(const id of ['b','c'])pipeline.nodes[id]={...pipeline.nodes.a,id,name:id}
  write()
  assert.equal(await steps('a','b','c','b'),'a,b,c')
  assert.equal(await steps('b'),'b,c')
  await assert.rejects(cli(['step','a','unknown']))
  await assert.rejects(cli(['step','--clear','a']))
  assert.deepEqual([p.step.id,...p.step.next],['b','c'],'a refused report changes nothing')
  assert.equal(await steps('c'),'c')
  assert.equal((await cli(['step','--clear'])).step,null)
  assert.equal(await steps('a'),'a','cleared assignments do not return')
  // Waiting for the user keeps the block. Finishing leaves it, unless more is assigned.
  const after=async state=>(await cli(['status',state])).step?.id
  assert.equal(await after('needs'),'a')
  assert.equal(await after('error'),'a')
  assert.equal(await after('done'),undefined)
  await steps('a','b')
  assert.equal(await after('done'),'a')
  await cli(['step','--clear'])
  await cli(['status','auto'])
  for(const id of ['b','c'])delete pipeline.nodes[id]
  for(const status of ['in_progress','review','done','blocked','verified']){
    pipeline.nodes.a.status=status
    write()
    assert.equal(design(tmp).pipeline.nodes.a.status,status)
  }
  pipeline.nodes.a.file='partial'
  write()
  assert.equal(design(tmp).pipeline,null)
  delete pipeline.nodes.a.file
  delete pipeline.nodes.a.status
  write()
  assert.equal(design(tmp).pipeline,null)
  // A real direct process for the Python PID check, no AI client or network.
  const mock=path.join(tmp,'claude.exe')
  fs.copyFileSync(process.execPath,mock)
  agent=spawn(mock,['-e','process.stdin.resume()'],{windowsHide:true})
  await once(agent,'spawn')
  const writes=[]
  p.shell={pid:process.pid,write:s=>writes.push(s)}
  await broker.identify()
  assert.equal(p.agent,agent.pid)
  // v0.9.5: no automatic opening greeting on CLI launch (zero wasted turns).
  assert.equal(broker.info(p).notice,'')
  p.state='idle';p.ready=true
  await broker.flush(p)
  assert.equal(writes.length,0)
  // Quiet mode/level toggles do not send turn-burning chat messages.
  mode.setLevel(p,'L4')
  assert.equal(broker.info(p).level,'L4')
  assert.equal(broker.info(q).level,'L2')
  await broker.flush(p)
  assert.equal(writes.length,0)
  // Explicit manual guide send works when requested and holds during approval.
  mode.requestGuide(p)
  assert.equal(broker.info(p).notice,'queued')
  p.state='needs';p.ready=true
  await broker.flush(p)
  assert.equal(writes.length,0)
  p.state='idle'
  await broker.flush(p)
  assert.match(writes[0],/NARANUI ON.*L4/)
  assert.ok(writes[0].length<650)
  assert.equal(writes[1],'\r')
  await broker.identify()
  p.ready=true;p.state='idle'
  await broker.flush(p)
  assert.equal(writes.length,2)
  p.ready=false
  // Only files that exist are named: always, or when needed. Without a guide of its own the project gets the one of the app.
  const says=options=>mode.instruction({cwd:tmp,...options}).match(/^NARANUI ON · (L\d).*?(?:\[항상 읽기\] (.*?)\. )?\[필요할 때만 읽기\] (.*?)\. (?:설계도가|\[작업)/).slice(1)
  let [level,always,later]=says({level:'L4'})
  assert.deepEqual([level,always,later.startsWith(path.join(guides,'README.md'))],['L4','.dev/pipeline.json (목표·완료 조건·진행 중인 블록)',true])
  assert.ok(mode.instruction({level:'L4',cwd:tmp}).includes('최종 산출물'))
  for(const name of ['README.md','decisions.md','progress.md'])fs.writeFileSync(path.join(tmp,'.dev',name),'')
  const src=path.join(tmp,'src')
  fs.mkdirSync(src)
  ;[,always,later]=says({cwd:src})
  assert.deepEqual([always.match(/\S+\.\w+/g),later.match(/\S+\.\w+/g)],[['../.dev/README.md','../.dev/pipeline.json','../.dev/progress.md'],['../.dev/decisions.md']])
  assert.match(mode.instruction({cwd:src,boundary:src}),/설계도가 아직 없다/)
  // An agent is told of the others and how to reach them, or it calls them behind the user's back.
  for(const said of [mode.instruction({cwd:tmp}),mode.instruction({cwd:src,boundary:src}),fs.readFileSync(path.join(guides,'README.md'),'utf8')])
    for(const word of ['nara ls','nara send','nara wait 30'])assert.ok(said.includes(word),word)
  p.state='idle'
  await cli(['off'])
  p.ready=true
  await broker.flush(p)
  assert.equal(writes.length,2,'mode off is quiet and sends no extra turn')
  assert.equal(broker.history.length,0)
  const saved=JSON.parse(JSON.stringify(broker.dump()))
  broker.restore(saved,['n1'])
  Object.assign(env,broker.register(1))
  const kept=broker.peers.get('n1')
  kept.shell=p.shell
  await broker.identify()
  assert.equal(kept.mode,false)
  assert.equal(kept.level,'L4')
  await cli(['on'])
  kept.state='idle';kept.ready=true
  await broker.flush(kept)
  assert.equal(writes.length,2,'mode on is quiet until explicitly requested')
  mode.requestGuide(kept)
  kept.shell.write=s=>{writes.push(s);kept.revision++}
  await broker.flush(kept)
  assert.match(writes[2],/NARANUI ON · L4 .*읽기/)
  assert.equal(writes.length,3)
  assert.equal(broker.info(kept).notice,'draft')
  kept.ready=false
  const send=valid=>broker.deliver('human','n1','테스트 요청',false,valid)
  await assert.rejects(send(()=>true))
  assert.equal(kept.messages.length,0)
  kept.ready=true
  kept.shell.write=s=>writes.push(s)
  await assert.rejects(send(()=>false))
  assert.equal(writes.length,3)
  assert.equal((await send(()=>true)).delivery,'submitted')
  assert.equal(writes[4],'\r')
  // An agent that is already running or newly started never receives an unsolicited greeting.
  for(const already of [true,false]){
    broker.kept=broker.savedModes=null
    broker.register(1)
    const own=broker.peers.get('n1'),got=[]
    Object.assign(own,{shell:{pid:process.pid,write:s=>got.push(s)},kept:already})
    await broker.identify()
    assert.equal(broker.info(own).notice,'')
    const flush=async()=>{own.state='idle';own.ready=true;await broker.flush(own);return got.splice(0).join('')}
    assert.equal(await flush(),'')
    mode.setMode(own,false)
    assert.equal(await flush(),'')
    mode.setMode(own,true)
    assert.equal(await flush(),'')
    mode.setLevel(own,'L3')
    assert.equal(await flush(),'')
    // Only explicit manual request sends a guide.
    mode.requestGuide(own)
    assert.match(await flush(),/NARANUI ON · L3/)
  }
  console.log('PASS L2, CLI, isolation, planned graph, approval hold, direct agent, toggle, restore, draft, files to read, agents in use')
})().finally(async()=>{
  broker.close()
  if(agent&&agent.exitCode===null){const done=once(agent,'exit');agent.kill();await done}
  fs.rmSync(tmp,{recursive:true,maxRetries:5})
})
