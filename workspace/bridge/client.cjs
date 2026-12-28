const net=require('node:net')
function request(action,args){
  const {NARANUI_PIPE:path,NARANUI_ID:id,NARANUI_KEY:key}=process.env
  return new Promise((resolve,reject)=>{
    if(!path||!key)return reject(Error('Run inside a NARANUI terminal'))
    const socket=net.connect(path)
    let data=''
    socket.setEncoding('utf8')
    socket.setTimeout(10000,()=>socket.destroy(Error('NARANUI timeout')))
    socket.on('error',reject)
    socket.on('connect',()=>socket.write(JSON.stringify({id,key,action,args})+'\n'))
    socket.on('data',chunk=>{data+=chunk})
    socket.on('end',()=>{
      try{
        const result=JSON.parse(data)
        if(result.error)reject(Error(result.error))
        else resolve(result)
      }catch(e){reject(e)}
    })
  })
}
async function main([action,...args]){
  if(!action||action==='on'||action==='off'){
    console.log(JSON.stringify(await request('mode',action?[action,...args]:[])))
    return
  }
  if(action==='sync'){
    const [id,...rest]=args,options={}
    if(!id||rest.length%2)throw Error('nara sync ID [--file PATH] [--anchor TEXT] [--note TEXT]')
    for(let i=0;i<rest.length;i+=2){
      if(!['--file','--anchor','--note'].includes(rest[i]))throw Error('unknown option')
      options[rest[i].slice(2)]=rest[i+1]
    }
    if(!(await request('mode',[])).mode)throw Error('NARANUI OFF')
    const {sync}=require('../sync.cjs')
    console.log(JSON.stringify(await sync(process.cwd(),id,options)))
    return
  }
  if(!['ls','send','reply','receipt','cancel','inbox','wait','status','step','note','notes','name'].includes(action)){
    console.log('nara [on|off] | nara ls | send n2 "message" | send n2 --file PATH | send n2 - (UTF-8 stdin) | reply n1 (same forms as send) | receipt SEQ | cancel SEQ|--all | inbox [--all] | wait [seconds] | sync ID [--file PATH] [--anchor TEXT] [--note TEXT] | step ID [다음ID …] | step --clear | notes [ID] | note ID "메모" (same forms as send) | status idle|running|done|needs|error|auto | name LABEL|auto')
    return
  }
  const sends=['send','reply','note'].includes(action)
  if(sends&&args[1]==='-')args[1]=require('node:fs').readFileSync(0,'utf8').trimEnd()
  else if(sends&&args[1]==='--file'){
    if(!args[2])throw Error('Expected a UTF-8 file path')
    args=[args[0],require('node:fs').readFileSync(args[2],'utf8').replace(/^\uFEFF/,'').trimEnd()]
  }
  if(action==='wait'){
    const until=Date.now()+1000*Math.min(300,Math.max(1,Number(args[0])||30))
    do{
      const response=await request('inbox',[])
      if(response.messages.length){console.log(JSON.stringify(response));return}
      await new Promise(done=>setTimeout(done,600))
    }while(Date.now()<until)
    console.log('{"messages":[]}')
  }else console.log(JSON.stringify(await request(action,args)))
}
if(require.main===module)main(process.argv.slice(2)).catch(err=>{console.error(err.message);process.exitCode=1})
module.exports=request
