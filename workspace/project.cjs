const fs=require('node:fs')
const path=require('node:path')

// Only an explicitly published pipeline belongs in the workspace.
function project(root){
  const result={root,name:path.basename(root),pipeline:null}
  const file=path.join(root,'.dev','pipeline.json')
  try{
    if(fs.statSync(file).size>4*1024*1024)throw Error('4 MB 초과')
    const data=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
    const {nodes,features}=data
    const string=s=>typeof s==='string'&&s.trim().length>0
    // Progress is independent of source evidence. Reject partial coordinates.
    const progress=new Set(['planned','in_progress','review','blocked','done','verified'])
    const unlinked=n=>progress.has(n.status)&&!['file','anchor','start','end','digest'].some(k=>Object.hasOwn(n,k))
    if(!nodes||Array.isArray(nodes)||!Array.isArray(features)||!features.length||
      Object.entries(nodes).some(([id,n])=>!string(id)||id in Object.prototype||n.id!==id||
        !string(n.name)||typeof n.note!=='string'||(!unlinked(n)&&(
        !string(n.file)||!string(n.anchor)||
        !Number.isInteger(n.start)||!Number.isInteger(n.end)||typeof n.digest!=='string'||!/^[a-f0-9]{64}$/.test(n.digest))))||
      features.some(f=>!string(f.id)||!string(f.name)||!Array.isArray(f.paths)||!f.paths.length||
        f.paths.some(p=>!string(p.label)||!Array.isArray(p.steps)||!p.steps.length||
          p.steps.some(k=>!string(k)||!Object.hasOwn(nodes,k)))))throw Error('탐색기 JSON 형식 확인 필요')
    data.name ||= result.name
    result.pipeline=data
  }catch(e){if(e.code!=='ENOENT')result.error='.dev/pipeline.json · '+e.message}
  return result
}
const isDir=dir=>{try{return fs.statSync(dir).isDirectory()}catch{return false}}
// Any program in a terminal can report a folder. A network path is refused: reading it would sign in to that server.
const usable=dir=>typeof dir==='string'&&path.isAbsolute(dir)&&!/^[\\/]{2}/.test(dir)&&isDir(dir)
// The project a folder belongs to: the nearest one upwards with a .dev folder.
function design(dir){
  if(!usable(dir))return null
  try{dir=fs.realpathSync.native(dir)}catch{} // one spelling per folder
  for(;;dir=path.dirname(dir)){
    if(isDir(path.join(dir,'.dev')))return project(dir)
    if(dir===path.dirname(dir))return null
  }
}
module.exports={design,usable}
