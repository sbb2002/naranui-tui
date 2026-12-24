const fs=require('node:fs')
const path=require('node:path')

const {validate}=require('../prototypes/neon/pipeline.js')
// Only an explicitly published pipeline belongs in the workspace.
function project(root){
  const result={root,name:path.basename(root),pipeline:null}
  const file=path.join(root,'.dev','pipeline.json')
  try{
    if(fs.statSync(file).size>4*1024*1024)throw Error('4 MB 초과')
    const data=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
    validate(data)
    data.name ||= result.name
    result.pipeline=data
  }catch(e){if(e.code!=='ENOENT')result.error='.dev/pipeline.json · '+e.message}
  return result
}
const isDir=dir=>{try{return fs.statSync(dir).isDirectory()}catch{return false}}
// Any program in a terminal can report a folder. A network path is refused: reading it would sign in to that server.
const usable=dir=>typeof dir==='string'&&path.isAbsolute(dir)&&!/^[\\/]{2}/.test(dir)&&isDir(dir)
// The project a folder belongs to: the nearest one upwards with a .dev folder.
function projectRoot(dir,boundary){
  if(!usable(dir))return null
  try{dir=fs.realpathSync.native(dir)}catch{} // one spelling per folder
  // Explicitly chosen folders are independent of a parent project's .dev.
  let stop
  if(boundary&&usable(boundary))try{stop=fs.realpathSync.native(boundary)}catch{}
  for(;;dir=path.dirname(dir)){
    if(isDir(path.join(dir,'.dev')))return dir
    if(dir===stop||dir===path.dirname(dir))return null
  }
}
function design(dir,boundary){
  const root=projectRoot(dir,boundary)
  return root?project(root):null
}
// The checked-out branch, read from .git itself: a prompt comes after every command, too often to start git each time.
// shortcut: only for a folder that holds .git, walk up when projects inside a repository need it.
function branch(dir){
  if(!usable(dir))return ''
  try{
    let git=path.join(dir,'.git')
    if(fs.statSync(git).isFile())git=path.resolve(dir,fs.readFileSync(git,'utf8').replace(/^gitdir:/,'').trim()) // a worktree
    if(!usable(git))return ''
    const head=fs.readFileSync(path.join(git,'HEAD'),'utf8').trim(),name=head.replace(/^ref: refs\/heads\//,'')
    if(name==='.invalid')return '' // a reftable repository keeps its branch elsewhere
    return name===head?head.slice(0,7):name
  }catch{return ''}
}
module.exports={design,usable,projectRoot,branch}
