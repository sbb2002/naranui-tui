const fs=require('node:fs')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const maxBytes=2*1024*1024
const text=(v,max)=>typeof v==='string'&&v.trim()!==''&&v.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)
const own=(o,k)=>Object.hasOwn(o,k)
// Memos on blocks live in the project, so the user and every agent see the same ones.
function load(root){
  const dev=path.join(root,'.dev'),file=path.join(dev,'notes.json')
  if(!fs.lstatSync(dev).isDirectory())throw Error('.dev · 일반 폴더 필요')
  let stat
  try{stat=fs.lstatSync(file)}catch(e){if(e.code==='ENOENT')return {file,notes:{}};throw e}
  if(!stat.isFile()||stat.nlink!==1||stat.size>maxBytes)throw Error('.dev/notes.json · 2 MB 이하 일반 파일 필요')
  let data
  try{data=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))}catch{throw Error('.dev/notes.json · JSON 형식 확인 필요')}
  const notes=data?.notes
  if(!notes||typeof notes!=='object'||Array.isArray(notes)||!Object.values(notes).every(list=>Array.isArray(list)&&
    list.every(n=>n&&text(n.id,100)&&text(n.author,100)&&text(n.body,4000)&&typeof n.updatedAt==='string')))throw Error('.dev/notes.json · 메모 형식 확인 필요')
  return {file,notes}
}
// Every change goes through the app's main process, one at a time, and touches one memo.
function change(project,{op,node,id,body},author){
  if(!project?.pipeline)throw Error('설계도를 찾을 수 없습니다.')
  if(typeof node!=='string'||!own(project.pipeline.nodes,node))throw Error('설계도에 없는 블록입니다.')
  const {file,notes}=load(project.root) // a broken file is reported, never replaced
  const list=own(notes,node)?notes[node]:[]
  if(op!=='delete'&&!text(body,4000))throw Error('메모는 1~4000자로 작성하세요.')
  const updatedAt=new Date().toISOString()
  if(op==='add'){
    if(list.length>=100)throw Error('블록마다 메모는 100개까지 남길 수 있습니다.')
    notes[node]=[...list,{id:randomUUID(),author,body:body.trim(),updatedAt}]
  }else{
    const at=list.findIndex(n=>n.id===id)
    if(at<0)throw Error('메모가 이미 바뀌었거나 지워졌습니다.')
    if(op==='edit')list[at]={...list[at],body:body.trim(),updatedAt}
    else if(op==='delete')list.splice(at,1)
    else throw Error('알 수 없는 작업')
    if(!list.length)delete notes[node]
  }
  const output=JSON.stringify({notes},null,2)+'\n'
  if(Buffer.byteLength(output)>maxBytes)throw Error('.dev/notes.json · 2 MB를 초과해 저장하지 않았습니다. 기존 메모를 정리해 주세요.')
  const tmp=file+'.'+randomUUID()+'.tmp'
  try{
    fs.writeFileSync(tmp,output,{flag:'wx'})
    fs.renameSync(tmp,file)
  }finally{fs.rmSync(tmp,{force:true})}
  return notes
}
module.exports={load,change}
