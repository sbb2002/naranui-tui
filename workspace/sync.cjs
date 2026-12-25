const fs=require('node:fs')
const path=require('node:path')
const {createHash,randomUUID}=require('node:crypto')
const {execFile}=require('node:child_process')
const {design}=require('./project.cjs')
const {validate}=require('../prototypes/neon/pipeline.js')
const hash=data=>createHash('sha256').update(data).digest('hex')
const cache=new Map()
function sourceFile(root,file){
  if(!/\.(py|[cm]?js|jsx|tsx?|html|css|vue|rs|go|java|cs|cpp|c|h|json|glsl|wgsl)$/i.test(file)||
    /[:\x00-\x1f]/.test(file)||path.isAbsolute(file))throw Error('프로젝트 안의 상대 소스 경로 필요')
  let name=root,stat
  for(const part of file.split(/[\\/]/)){
    if(!part||part==='.'||part==='..'||/[. ]$/.test(part)||/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part))throw Error('허용되지 않는 경로')
    name=path.join(name,part)
    stat=fs.lstatSync(name,{bigint:true})
    if(stat.isSymbolicLink())throw Error('링크 경로 제외')
  }
  if(!stat.isFile()||stat.size>2000000n)throw Error('일반 파일 2 MB 이하만 지원')
  return {path:name,stamp:[stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join(':')}
}
function readSpans(groups){
  return new Promise((resolve,reject)=>{
    const child=execFile('python.exe',['-I','-B','-X','utf8',path.join(__dirname,'bridge','source.py')],
      {windowsHide:true,timeout:9000,maxBuffer:4*1024*1024},(error,out)=>{
        if(error)return reject(Error('Python 소스 검사 실패'))
        try{resolve(JSON.parse(out))}catch{reject(Error('검사 결과 형식 오류'))}
      })
    child.stdin.on('error',()=>{})
    child.stdin.end(JSON.stringify(groups))
  })
}
async function scan(root,nodes,fresh=false){
  const files=new Map(),result=Object.create(null)
  for(const {id,file,anchor} of Object.values(nodes)){
    if(!file)continue
    try{
      if(!files.has(file))files.set(file,{...sourceFile(root,file),nodes:[]})
      files.get(file).nodes.push({id,anchor})
    }catch(e){result[id]={error:e.code?'파일 없음 또는 읽기 실패':e.message}}
  }
  const key=hash(JSON.stringify([...files.values()]))
  const prev=cache.get(root)
  if(files.size){
    if(!fresh&&prev?.key===key)Object.assign(result,prev.result)
    else{
      const spans=await readSpans([...files.values()])
      if(cache.size>=32)cache.delete(cache.keys().next().value)
      cache.set(root,{key,result:spans})
      Object.assign(result,spans)
    }
  }
  return result
}
async function audit(project){
  const {root,pipeline}=project
  const issues=Object.create(null),live=Object.create(null)
  let found
  try{found=await scan(root,pipeline.nodes)}catch(e){return {issues,error:e.message}}
  for(const node of Object.values(pipeline.nodes)){
    if(!node.file)continue
    const {area,...span}=found[node.id]||{error:'검사 실패'}
    if(area)live[node.id]={link:node.file+' '+node.anchor,area}
    const warning=span.error||(span.digest!==node.digest?'코드 변경':
      span.start!==node.start||span.end!==node.end?'위치 이동':'')
    if(warning)issues[node.id]={warning,...span}
  }
  return {issues,live}
}
function writable(root){
  const dev=path.join(root,'.dev'),file=path.join(dev,'pipeline.json')
  const stat=fs.lstatSync(file)
  if(!fs.lstatSync(dev).isDirectory()||!stat.isFile()||stat.nlink!==1)throw Error('일반 설계도 파일만 갱신할 수 있습니다.')
  return file
}
// Explicit per-block sync only. Observation never accepts source edits on the user's behalf.
async function sync(dir,id,options={}){
  const project=design(dir)
  if(!project?.pipeline||!Object.hasOwn(project.pipeline.nodes,id))throw Error('설계도와 블록 ID 확인 필요')
  const {root}=project,file=writable(root),old=fs.readFileSync(file)
  const data=validate(JSON.parse(old.toString('utf8').replace(/^\uFEFF/,'')))
  const node=data.nodes[id]
  const source=options.file||node.file,anchor=options.anchor||(options.file?'@file':node.anchor)
  if(!source||!anchor)throw Error('소스 연결 필요 · nara sync ID --file 상대경로')
  const before=sourceFile(root,source)
  const {area,...actual}=(await scan(root,[{id,file:source,anchor}],true))[id]||{error:'위치 확인 실패'}
  if(actual.error)throw Error(actual.error)
  const changed=node.digest!==actual.digest||source!==node.file||anchor!==node.anchor
  if(changed){
    delete node.code
    delete node.evidence
    if(node.status==='verified')node.status='done'
  }
  if(options.note!==undefined)node.note=options.note
  Object.assign(node,actual,{file:source,anchor,kind:anchor==='@file'?'파일':anchor.startsWith('~')?'문자열':'AST'})
  validate(data)
  const output=JSON.stringify(data,null,2)+'\n'
  if(Buffer.byteLength(output)>4*1024*1024)throw Error('설계도 4 MB 초과')
  const tmp=file+'.'+randomUUID()+'.tmp'
  fs.writeFileSync(tmp,output,{flag:'wx'})
  try{
    if(!fs.readFileSync(writable(root)).equals(old)||sourceFile(root,source).stamp!==before.stamp)
      throw Error('동시에 변경되었습니다. 최신 파일을 확인하세요.')
    fs.renameSync(tmp,file)
  }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
  return {id,changed,...actual}
}
module.exports={audit,sync,sourceFile,hash}
