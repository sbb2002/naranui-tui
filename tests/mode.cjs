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
  const pipeline=JSON.parse(mode.on.match(/\{.*\}/)[0])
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
  assert.equal(broker.info(p).notice,'queued')
  p.state='needs';p.ready=true
  await broker.flush(p)
  assert.equal(writes.length,0)
  p.state='idle'
  await broker.flush(p)
  assert.match(writes[0],/NARANUI ON.*L2/)
  assert.equal(writes[1],'\r')
  await broker.identify()
  p.ready=true;p.state='idle'
  await broker.flush(p)
  assert.equal(writes.length,2)
  p.ready=false
  mode.setLevel(p,'L4')
  assert.equal(broker.info(p).level,'L4')
  assert.equal(broker.info(q).level,'L2')
  assert.match(mode.instruction(p.level),/L4 적용.*최종 산출물.*중간 검토/)
  await cli(['off'])
  p.ready=true
  await broker.flush(p)
  assert.match(writes[2],/NARANUI OFF/)
  assert.equal(writes[3],'\r')
  assert.equal(broker.history.length,0)
  const saved=JSON.parse(JSON.stringify(broker.dump()))
  broker.restore(saved,['n1'])
  Object.assign(env,broker.register(1))
  const kept=broker.peers.get('n1')
  kept.shell=p.shell
  await broker.identify()
  assert.equal(kept.mode,false)
  assert.equal(kept.level,'L4')
  assert.equal(broker.info(kept).notice,'submitted')
  await cli(['on'])
  kept.state='idle';kept.ready=true
  kept.shell.write=s=>{writes.push(s);kept.revision++}
  await broker.flush(kept)
  assert.match(writes[4],/NARANUI ON · L4 적용/)
  assert.equal(writes.length,5)
  assert.equal(broker.info(kept).notice,'draft')
  kept.ready=false
  const send=valid=>broker.deliver('human','n1','테스트 요청',false,valid)
  await assert.rejects(send(()=>true))
  assert.equal(kept.messages.length,0)
  kept.ready=true
  kept.shell.write=s=>writes.push(s)
  await assert.rejects(send(()=>false))
  assert.equal(writes.length,5)
  assert.equal((await send(()=>true)).delivery,'submitted')
  assert.equal(writes[6],'\r')
  console.log('PASS L2, CLI, isolation, planned graph, approval hold, direct agent, toggle, restore, draft')
})().finally(async()=>{
  broker.close()
  if(agent&&agent.exitCode===null){const done=once(agent,'exit');agent.kill();await done}
  fs.rmSync(tmp,{recursive:true,maxRetries:5})
})
