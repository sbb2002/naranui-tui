const assert=require('node:assert/strict')
const {Broker}=require('../workspace/bridge/broker.cjs')
const request=require('../workspace/bridge/client.cjs')
const {once}=require('node:events')

;(async()=>{
  const broker=new Broker(()=>{})
  try{
    await once(broker.server,'listening')
    const a=broker.register(1), b=broker.register(2)
    Object.assign(process.env,a)
    const list=await request('ls',[])
    assert.equal(list.a2a,true)
    assert.equal(list.self,'n1')
    assert.equal(list.peers.length,2)
    assert(!JSON.stringify(list).includes(a.NARANUI_KEY))
    const message="가사 검토 '테스트'\nC:\\repo"
    const queued=await request('send',['n2',message])
    assert.equal(queued.delivery,'queued')
    assert.equal(queued.enterSent,false)
    assert.equal(queued.reason,'no_direct_agent')
    assert.deepEqual(await request('receipt',['1']),queued)
    assert.equal(broker.snapshot().history[0].display,message)
    const raw="(a2a/1.1 :from n1 :to (n2) :seq 2 :intent TASK :payload (P '검토'))"
    await request('send',['n2',raw])
    assert.equal(broker.snapshot().history[1].display,'검토')
    await assert.rejects(request('send',['n2',raw]),/expected seq/)
    await assert.rejects(request('send',['n2',raw.replace('n1','human')]),/mismatch/)
    await assert.rejects(request('send',['n2',raw.replace('n2','n3')]),/mismatch/)
    await assert.rejects(request('send',['n2','(a2a/1.1 bad)']))
    await assert.rejects(request('send',['n7','test']))
    await assert.rejects(request('send',['n2','\x1b[2J']))
    process.env.NARANUI_ID='n2'
    await assert.rejects(request('inbox',[]),/unknown session/)
    Object.assign(process.env,b)
    await assert.rejects(request('receipt',['1']),/unknown/)
    const {messages}=await request('inbox',[])
    assert.equal(messages.length,2)
    assert(messages[0].wire.includes('가사 검토'))
    assert.equal(messages[1].wire,raw)
    assert(messages.every(m=>m.reply.startsWith('nara reply n1 ')))
    assert.deepEqual((await request('inbox',[])).messages,[])
    assert.equal((await request('inbox',['--all'])).messages.length,2)
    broker.enabled=false
    await request('reply',['n1',message])
    Object.assign(process.env,a)
    const [answer]=(await request('inbox',[])).messages
    assert.equal(answer.wire,message)
    assert.equal(answer.reply,undefined) // an answer does not ask for another answer
    // Claude Code runs commands in Git Bash.
    const bash=['C:/Program Files/Git/bin/bash.exe'].find(require('node:fs').existsSync)
    if(bash){
      const sh=(text)=>require('node:util').promisify(require('node:child_process').execFile)(bash,['-c',text],{env:{...process.env,PATH:require('node:path').resolve(__dirname,'../workspace/bridge')+';'+process.env.PATH}})
      assert.equal(JSON.parse((await sh("nara send n2 '/경로 $값 \"따옴표\"'")).stdout).delivery,'queued')
      Object.assign(process.env,b)
      const [got]=(await request('inbox',[])).messages
      assert.equal(got.wire,'/경로 $값 "따옴표"')
      assert(got.reply) // send always asks, whatever was exchanged before
      Object.assign(process.env,a)
    }else console.log('SKIP Git Bash is not installed')
    assert.equal((await request('receipt',['1'])).delivery,'inbox')
    for(const state of ['idle','needs','error','done','running','auto']){
      const value=await request('status',[state])
      assert.equal(value.override,state==='auto'?'':state)
    }
    for(let i=0;i<100;i++)await request('send',['n2','ping'])
    await assert.rejects(request('send',['n2','overflow']),/full/)
    assert.equal(broker.history.length,100)
    console.log('PASS local pipe, routing, validation, replay, Unicode, toggle, status, capacity')
  }finally{broker.close()}
})()
