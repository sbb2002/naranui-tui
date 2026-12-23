const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {sync,sourceFile}=require('../workspace/sync.cjs')
const {review,baseline,prepare,sendRequest}=require('../workspace/review.cjs')
const {design}=require('../workspace/project.cjs')
;(async()=>{
  const root=fs.realpathSync.native(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'nara-sync-')))
  try{
    const dev=path.join(root,'.dev'),source=path.join(root,'demo.py')
    fs.mkdirSync(dev)
    const file=path.join(dev,'pipeline.json')
    const save=data=>fs.writeFileSync(file,JSON.stringify(data))
    const inspect=async()=> (await review(dev,design(root))).check
    save({nodes:{a:{id:'a',name:'걷기',note:'test',status:'done',code:'excluded'}},
      features:[{id:'f',name:'웹',paths:[{label:'이동',steps:['a']}]}]})
    const first=await inspect()
    assert.equal(first.base.data.nodes.a.code,undefined)
    fs.writeFileSync(source,'def walk():\r\n    return 1\r\n')
    await sync(root,'a',{file:'demo.py',anchor:'walk',note:'걷기 속도'})
    const plan=design(root).pipeline
    assert.equal(plan.nodes.a.note,'걷기 속도')
    Object.assign(plan.nodes.a,{status:'verified',evidence:'test'})
    save(plan)
    assert.deepEqual(Object.keys((await inspect()).issues),[])
    fs.writeFileSync(source,'\ndef walk():\n    return 1\n')
    assert.equal((await inspect()).issues.a.warning,'위치 이동')
    await sync(root,'a')
    assert.equal(design(root).pipeline.nodes.a.status,'verified')
    fs.writeFileSync(source,'def walk():\n    return 22\n')
    assert.equal((await inspect()).issues.a.warning,'코드 변경')
    await sync(root,'a')
    const updated=design(root)
    assert.equal(updated.pipeline.nodes.a.status,'done')
    assert.equal(updated.pipeline.nodes.a.evidence,undefined)
    assert.deepEqual((await inspect()).base,first.base)
    baseline(dev,updated,true)
    assert.equal((await inspect()).base.data.nodes.a.note,'걷기 속도')
    await sync(root,'a',{anchor:'~def walk'})
    fs.writeFileSync(source,'def walk(): pass\ndef walk(): pass\n')
    assert.ok((await inspect()).issues.a.warning)
    await assert.rejects(sync(root,'a'))
    await sync(root,'a',{file:'demo.py'})
    assert.equal(design(root).pipeline.nodes.a.anchor,'@file')
    fs.unlinkSync(source)
    assert.ok((await inspect()).issues.a.warning)
    for(const bad of ['../demo.py','C:/user/a.py','//host/share/a.py','NUL.py'])assert.throws(()=>sourceFile(root,bad))
    const t={id:'n1',agent:123,mode:true,cwd:root,level:'L4'}
    const broker={peers:new Map([['n1',t]]),deliver:(src,dst,text,r,valid)=>{assert.ok(valid());return text}}
    const info=prepare(broker,root,'a')
    assert.equal(info.targets.length,1)
    const args={revision:info.revision,dst:'n1',agent:123,level:'L4',request:'조금 느리게'}
    const send=()=>sendRequest(broker,root,'a',args)
    assert.match(await send(),/L4.*느리게.*이동.*demo.py.*nara sync/)
    t.agent++
    await assert.rejects(send())
    t.agent--
    t.level='L2'
    await assert.rejects(send())
    t.level='L4'
    save(plan)
    await assert.rejects(send())
    console.log('PASS sync, verification, paths, baseline, agent, level, revision')
  }finally{fs.rmSync(root,{recursive:true,force:true})}
})()
