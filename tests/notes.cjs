// Block memos: shared by the app and nara, one change at a time, never replacing a file it cannot read.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {load,change}=require('../workspace/notes.cjs')
const {design}=require('../workspace/project.cjs')
const {review}=require('../workspace/review.cjs')
const {validate}=require('../prototypes/neon/pipeline.js')
const {Broker}=require('../workspace/bridge/broker.cjs')
;(async()=>{
  const root=fs.realpathSync.native(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'nara-notes-')))
  const file=path.join(root,'.dev','notes.json')
  let broker
  try{
    fs.mkdirSync(path.join(root,'.dev'))
    const plan={nodes:{a:{id:'a',name:'걷기',note:'test',status:'done'}},criteria:[{label:'걷기 확인',steps:['a'],feature:'f'}],
      features:[{id:'f',name:'웹',paths:[{label:'기본',steps:['a'],role:'primary'},{label:'느릴 때',steps:['a'],role:'fallback',when:'저사양'}]}]}
    validate(plan)
    assert.throws(()=>validate({...plan,criteria:[{label:'x',steps:['a'],feature:'none'}]}))
    fs.writeFileSync(path.join(root,'.dev','pipeline.json'),JSON.stringify(plan))
    const project=design(root)
    assert.deepEqual(load(root).notes,{})
    // A .dev junction must be rejected even before the first memo exists.
    const nested=path.join(root,'nested'),link=path.join(nested,'.dev')
    fs.mkdirSync(nested)
    fs.symlinkSync(path.join(root,'.dev'),link,'junction')
    assert.throws(()=>change({...project,root:nested},{op:'add',node:'a',body:'x'},'사람'),/일반 폴더/)
    assert.equal(fs.existsSync(file),false)
    fs.unlinkSync(link)
    const [note]=change(project,{op:'add',node:'a',body:' 조금 느리게\n<b> '},'사람').a
    assert.equal(note.body,'조금 느리게\n<b>')
    broker=new Broker(()=>{},true)
    broker.register(1)
    const peer=broker.peers.get('n1')
    Object.assign(peer,{cwd:root,auto:'Claude'})
    assert.equal((await broker.command(peer,'notes',['a'])).notes.a.length,1)
    assert.equal((await broker.command(peer,'note',['a','확인했습니다'])).notes.a[1].author,'Claude')
    for(const [action,args] of [['note',['a']],['note',['b','x']],['notes',['constructor']]])await assert.rejects(broker.command(peer,action,args))
    assert.equal(change(project,{op:'edit',node:'a',id:note.id,body:'빠르게'},'사람').a[0].body,'빠르게')
    assert.equal((await review(path.join(root,'base'),project)).notes.a.length,2)
    for(const bad of [{op:'add',node:'a',body:' '},{op:'add',node:'a',body:'x'.repeat(4001)},{op:'add',node:'__proto__',body:'x'},{op:'edit',node:'a',id:'none',body:'x'},{op:'x',node:'a',id:note.id,body:'x'}])
      assert.throws(()=>change(project,bad,'사람'))
    for(const n of load(root).notes.a)change(project,{op:'delete',node:'a',id:n.id},'사람')
    assert.deepEqual(load(root).notes,{})
    // Use Korean text so character counts cannot pass in place of UTF-8 byte counts.
    const bulk={a:[{...note,body:'가'}],b:[],c:[]}
    const serialize=()=>JSON.stringify({notes:bulk},null,2)+'\n'
    for(let i=0;i<180;i++){
      const list=i%2?bulk.b:bulk.c
      list.push({...note,id:'m'+i,body:'가'})
    }
    let remaining=2*1024*1024-Buffer.byteLength(serialize())
    for(const item of [...bulk.b,...bulk.c]){
      const count=Math.min(3998,Math.floor(remaining/3))
      item.body+='가'.repeat(count)
      remaining-=3*count
      if(remaining<3){item.body+='x'.repeat(remaining);break}
    }
    const full=serialize()
    assert.equal(Buffer.byteLength(full),2*1024*1024)
    fs.writeFileSync(file,full)
    for(const op of ['add','edit']){
      assert.throws(()=>change(project,{op,node:'a',id:note.id,body:'가나'},'사람'),/2 MB/)
      assert.equal(fs.readFileSync(file,'utf8'),full)
      assert.equal(load(root).notes.a[0].body,'가')
    }
    change(project,{op:'edit',node:'a',id:note.id,body:'나'},'사람')
    assert.equal(load(root).notes.a[0].body,'나')
    fs.writeFileSync(file,'{broken')
    assert.throws(()=>change(project,{op:'add',node:'a',body:'x'},'사람'))
    assert.equal(fs.readFileSync(file,'utf8'),'{broken')
    assert.match((await review(path.join(root,'base'),project)).notesError,/notes\.json/)
    assert.deepEqual(fs.readdirSync(path.join(root,'.dev')).sort(),['notes.json','pipeline.json'])
    console.log('PASS memos, nara, author, limits, broken file kept')
  }finally{
    clearInterval(broker?.timer);broker?.server.close()
    fs.rmSync(root,{recursive:true,force:true})
  }
})()
