const fs=require('node:fs')
const path=require('node:path')
const {usable,projectRoot,design}=require('./project.cjs')
const {levels}=require('./bridge/mode.cjs')
const {schema,validate}=require('../prototypes/neon/pipeline.js')
const agents=['CLAUDE.md','AGENTS.md','GEMINI.md']
const template=name=>fs.readFileSync(path.join(__dirname,'templates',name+'.md'),'utf8')
const json=data=>JSON.stringify(data,null,2)+'\n'
const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false})
const configPath=root=>path.join(root,'.dev','project.json')
// parent: a new project goes below it, so a whole drive is fine too.
function local(folder,parent){
  if(!usable(folder)||stat(folder)?.isSymbolicLink())throw Error('이 PC에 실제로 있는 폴더를 지정하세요.')
  const dir=fs.realpathSync.native(folder)
  if(!usable(dir)||!parent&&dir===path.parse(dir).root)throw Error('드라이브 아래의 프로젝트 폴더를 선택하세요.')
  return dir
}
function checkDir(dir){
  const s=stat(dir)
  if(s&&!s.isDirectory())throw Error(path.basename(dir)+' · 실제 폴더가 필요합니다.')
}
function config(root){
  checkDir(path.join(root,'.dev'))
  const file=configPath(root),s=stat(file)
  if(!s)return null
  if(!s.isFile()||s.size>262144)throw Error('project.json 파일 확인 필요')
  const data=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
  const n=data?.naranui
  if(!levels.includes(n?.defaultLevel)||typeof n.enabled!=='boolean')
    throw Error('기존 .dev/project.json의 naranui.enabled와 defaultLevel을 확인하세요.')
  return n
}
function defaults(dir,boundary){
  const root=projectRoot(dir,boundary)
  if(root)try{return config(root)}catch{return null}
  return null
}
function inspect(folder){
  const root=local(folder)
  const current=config(root)
  const pipeline=stat(path.join(root,'.dev','pipeline.json'))
  if(pipeline&&!pipeline.isFile())throw Error('pipeline.json · 일반 파일 필요')
  return {root,current,hasPlan:!!pipeline,warning:pipeline?design(root)?.error:''}
}
function entry(file){
  const s=stat(file)
  const block=template('entry')
  if(!s)return block
  if(!s.isFile()||s.nlink!==1||s.size>2097152)throw Error(path.basename(file)+' · 일반 UTF-8 문서만 지원합니다.')
  const bytes=fs.readFileSync(file)
  const old=bytes.toString('utf8')
  if(!Buffer.from(old).equals(bytes)||old.includes('\0'))throw Error(path.basename(file)+' · UTF-8 확인 필요')
  const begin='<!-- NARANUI:BEGIN -->',end='<!-- NARANUI:END -->'
  const a=old.indexOf(begin),b=old.indexOf(end)
  const crlf=old.includes('\r\n')
  const body=block.trimEnd().replace(/\r?\n/g,crlf?'\r\n':'\n')
  if(a<0&&b<0)return old+(crlf?'\r\n\r\n':'\n\n')+body+(crlf?'\r\n':'\n')
  if(a<0||b<a||a!==old.lastIndexOf(begin)||b!==old.lastIndexOf(end))
    throw Error(path.basename(file)+' · 나란히 관리 표시가 손상되었습니다.')
  const next=old.slice(0,a)+body+old.slice(b+end.length)
  return old===next?null:next
}
function setup(folder,options){
  const {create,name,enabled,level,selected,goal='',constraints=''}=options
  if(typeof create!=='boolean'||typeof enabled!=='boolean'||!levels.includes(level)||
    !Array.isArray(selected)||selected.some(k=>!agents.includes(k))||
    typeof goal!=='string'||goal.length>500||typeof constraints!=='string'||constraints.length>4000)
    throw Error('프로젝트 옵션을 확인하세요.')
  const dir=local(folder,create)
  if(create&&(typeof name!=='string'||!name||name!==name.trim()||name.length>100||
    /[<>:"/\\|?*\x00-\x1f]|\.$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)))
    throw Error('사용할 수 없는 프로젝트 이름입니다.')
  const root=create?path.join(dir,name):dir
  if(create&&stat(root))throw Error('같은 이름의 폴더가 있습니다. ‘쓰던 폴더에 설계도 추가’를 사용하세요.')
  const info=create?{}:inspect(root)
  const dev=path.join(root,'.dev'),versions=path.join(dev,'versions')
  checkDir(versions)
  const plan=validate({$schema:'./pipeline.schema.json',name:path.basename(root),goal:goal.trim(),criteria:[],
    nodes:{brief:{id:'brief',name:'요구사항 확인',note:'목표와 완료 조건을 합의하고 구현 전 기능별 경로를 작성하세요.',status:'planned'}},
    features:[{id:'design',name:'설계 시작',paths:[{label:'기본',steps:['brief']}]}]})
  const initial={'pipeline.json':json(plan),'pipeline.schema.json':json(schema),
    'project.json':json({name:path.basename(root),naranui:{enabled,defaultLevel:level},constraints:constraints.trim()})}
  for(const key of ['README','design','philosophy','automation','decisions','progress'])initial[key+'.md']=template(key)
  const writes=[]
  function queue(file,content){
    const s=stat(file)
    if(s&&!s.isFile())throw Error(path.basename(file)+' · 일반 파일 필요')
    if(content!==null)writes.push({file,content,old:s?fs.readFileSync(file):null})
  }
  for(const [key,content] of Object.entries(initial)){
    const file=path.join(dev,key)
    queue(file,stat(file)?null:content)
  }
  for(const agent of new Set(selected)){
    const file=path.join(root,agent)
    queue(file,entry(file))
  }
  // Preflight all paths before touching the user's documents. Only replace known entry blocks.
  const made=[],written=[]
  try{
    for(const target of [root,dev,versions]){
      if(!stat(target)){fs.mkdirSync(target);made.push(target)}
      else if(create&&target===root)throw Error('이미 존재하는 폴더입니다.')
      checkDir(target)
    }
    for(const job of writes){
      const {file,old,content}=job
      if(old){
        if(!stat(file)?.isFile()||!fs.readFileSync(file).equals(old))throw Error('작업 중 파일이 변경되었습니다.')
        const tmp=file+'.'+require('node:crypto').randomUUID()+'.tmp'
        fs.writeFileSync(tmp,content,{flag:'wx'})
        try{fs.renameSync(tmp,file)}catch(e){fs.unlinkSync(tmp);throw e}
      }else fs.writeFileSync(file,content,{flag:'wx'})
      written.push(job)
    }
  }catch(e){
    for(const {file,old,content} of written.reverse())try{
      if(stat(file)?.isFile()&&fs.readFileSync(file,'utf8')===content){
        if(old)fs.writeFileSync(file,old)
        else fs.unlinkSync(file)
      }
    }catch{}
    for(const dir of made.reverse())try{fs.rmdirSync(dir)}catch{}
    throw e
  }
  return {root,changed:writes.map(w=>path.relative(root,w.file)),warning:info.warning}
}
module.exports={inspect,setup,defaults,local}
