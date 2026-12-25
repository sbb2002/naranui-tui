const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {setup,defaults,inspect,local}=require('../workspace/setup.cjs')
const {branch}=require('../workspace/project.cjs')
const {design}=require('../workspace/project.cjs')
const {validate,schema}=require('../prototypes/neon/pipeline.js')
const mode=require('../workspace/bridge/mode.cjs')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'nara-setup-'))
const options={create:true,name:'숲 프로젝트',level:'L4',enabled:true,selected:['CLAUDE.md','AGENTS.md'],goal:'걷기'}
try{
  for(const name of ['..','C:','a/b','CON','a.','../bad'])assert.throws(()=>setup(temp,{...options,name}))
  assert.throws(()=>setup(temp,{...options,selected:['../out']}))
  const {root}=setup(temp,options)
  assert.throws(()=>setup(temp,options))
  const read=file=>fs.readFileSync(path.join(root,file),'utf8')
  assert.match(read('CLAUDE.md'),/\.dev\/README\.md.*항상 읽기/)
  // The guide names every document that comes with it.
  for(const name of fs.readdirSync(path.join(root,'.dev')).filter(n=>n.endsWith('.md')&&n!=='README.md'))assert.ok(read('.dev/README.md').includes('| '+name),name)
  assert.ok(!fs.existsSync(path.join(root,'GEMINI.md')))
  assert.ok(fs.statSync(path.join(root,'.dev/versions')).isDirectory())
  assert.deepEqual(JSON.parse(read('.dev/pipeline.schema.json')),schema)
  const before=read('.dev/pipeline.json')
  const nested=path.join(root,'src')
  fs.mkdirSync(nested)
  assert.equal(design(nested).pipeline.goal,'걷기')
  assert.equal(design(nested,nested),null)
  assert.equal(defaults(nested,nested),null)
  assert.equal(design(nested,root).pipeline.goal,'걷기')
  assert.equal(defaults(nested).defaultLevel,'L4')
  const peer={mode:true,level:'L2'}
  mode.applyDefaults(peer,defaults(nested))
  assert.equal(peer.level,'L4')
  peer.levelPinned=true
  mode.setLevel(peer,'L1')
  mode.applyDefaults(peer,{enabled:false,defaultLevel:'L3'})
  assert.equal(peer.level,'L1')
  assert.equal(peer.mode,false)
  assert.equal(mode.state(peer).pinned,true)
  const convert={...options,create:false,enabled:false,level:'L2',selected:[...options.selected,'GEMINI.md']}
  fs.writeFileSync(path.join(root,'GEMINI.md'),'\uFEFF기존 지침\r\n')
  assert.deepEqual(setup(root,convert).changed,['GEMINI.md'])
  assert.ok(read('GEMINI.md').startsWith('\uFEFF기존 지침\r\n'))
  assert.deepEqual(setup(root,convert).changed,[])
  assert.equal(read('.dev/pipeline.json'),before)
  assert.equal(inspect(root).current.defaultLevel,'L4')
  const p=JSON.parse(before)
  p.features[0].paths[0].steps=['missing']
  assert.throws(()=>validate(p),/features\[0\].paths\[0\].steps\[0\]/)
  p.features[0].paths[0].steps=['brief']
  p.nodes.brief.status='invalid'
  assert.throws(()=>validate(p),/nodes.brief.status/)
  p.nodes.brief.status='review'
  p.criteria=[{label:'검증',steps:['unknown']}]
  assert.throws(()=>validate(p),/criteria\[0\]/)
  fs.writeFileSync(path.join(root,'.dev/pipeline.json'),JSON.stringify(p))
  assert.match(inspect(root).warning,/criteria\[0\]/)
  const bare=path.join(temp,'bare')
  fs.mkdirSync(bare)
  fs.writeFileSync(path.join(bare,'AGENTS.md'),'<!-- NARANUI:BEGIN -->')
  assert.throws(()=>setup(bare,convert))
  assert.deepEqual(fs.readdirSync(bare),['AGENTS.md'])
  const link=path.join(bare,'.dev')
  fs.symlinkSync(root,link,'junction')
  assert.throws(()=>setup(bare,convert))
  fs.unlinkSync(link)
  // A drive can hold a new project but cannot be one.
  const drive=path.parse(temp).root
  assert.equal(local(drive,true),drive)
  assert.throws(()=>local(drive))
  // The branch in the project list: plain, worktree, detached, reftable, no repository, and a network path that must not be followed.
  const repo=path.join(temp,'repo'),tree=path.join(temp,'tree'),put=(file,text)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text)}
  put(path.join(repo,'.git/HEAD'),'ref: refs/heads/feature/a b\n')
  put(path.join(repo,'.git/worktrees/tree/HEAD'),'0123456789abcdef0123456789abcdef01234567\n')
  put(path.join(tree,'.git'),'gitdir: ../repo/.git/worktrees/tree\n')
  assert.deepEqual([branch(repo),branch(tree),branch(bare)],['feature/a b','0123456',''])
  put(path.join(repo,'.git/HEAD'),'ref: refs/heads/.invalid\n')
  put(path.join(tree,'.git'),'gitdir: \\\\127.0.0.1\\c$\n')
  assert.deepEqual([branch(repo),branch(tree)],['',''])
  console.log('PASS initialization, conversion, repeat, preservation, guards, schema, level precedence, drive, branch')
}finally{fs.rmSync(temp,{recursive:true,force:true})}
