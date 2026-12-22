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
    await request('send',['n2',message])
    const raw="(a2a/1.1 :from n1 :to (n2) :seq 2 :intent TASK :payload (P '검토'))"
    await request('send',['n2',raw])
    await assert.rejects(request('send',['n2',raw]),/expected seq/)
    await assert.rejects(request('send',['n2',raw.replace('n1','human')]),/mismatch/)
    await assert.rejects(request('send',['n2',raw.replace('n2','n3')]),/mismatch/)
    await assert.rejects(request('send',['n2','(a2a/1.1 bad)']))
    await assert.rejects(request('send',['n7','test']))
    await assert.rejects(request('send',['n2','\x1b[2J']))
    process.env.NARANUI_ID='n2'
    await assert.rejects(request('inbox',[]),/unknown session/)
    Object.assign(process.env,b)
    const {messages}=await request('inbox',[])
    assert.equal(messages.length,2)
    assert(messages[0].wire.includes('가사 검토'))
    assert.equal(messages[1].wire,raw)
    assert.deepEqual((await request('inbox',[])).messages,[])
    assert.equal((await request('inbox',['--all'])).messages.length,2)
    broker.enabled=false
    await request('send',['n1',message])
    Object.assign(process.env,a)
    assert.equal((await request('inbox',[])).messages[0].wire,message)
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
