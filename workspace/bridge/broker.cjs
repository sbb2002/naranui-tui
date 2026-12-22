const net=require('node:net')
const {join}=require('node:path')
const {randomUUID}=require('node:crypto')
const {execFile}=require('node:child_process')
const run=(script,args=[],input={})=>new Promise((resolve,reject)=>{
  const child=execFile('python.exe',['-I','-B','-X','utf8',join(__dirname,script),...args],
    {windowsHide:true,timeout:5000},(err,out)=>{
      if(err)return reject(Error('Python bridge unavailable: '+script))
      try{
        const result=JSON.parse(out)
        if(result.error)reject(Error(result.error))
        else resolve(result)
      }catch{reject(Error('Invalid bridge response'))}
    })
  child.stdin.on('error',()=>{})
  child.stdin.end(JSON.stringify(input))
})
const ensure=(ok,msg)=>{if(!ok)throw Error(msg)}
const states=['idle','running','done','needs','error','starting','ended']
class Broker{
  constructor(update,enabled=true){
    this.update=update
    this.enabled=enabled
    this.peers=new Map()
    this.history=[]
    this.seq=new Map()
    this.pipe='\\\\.\\pipe\\naranui-'+randomUUID()
    this.server=net.createServer(socket=>this.receive(socket))
    this.server.listen(this.pipe)
    this.timer=setInterval(()=>this.identify(),1000)
  }
  async identify(){
    for(const p of this.peers.values())if(p.shell)p.pid=p.shell.pid
    const list=[...this.peers.values()].filter(p=>p.pid)
    if(!list.length||this.scanning)return
    this.scanning=true
    try{
      const found=await run('agents.py',list.map(p=>String(p.pid)))
      for(const peer of list){
        const {name='',pid}=found[peer.pid]||{}
        if(peer.auto!==name||peer.agent!==pid){
          peer.auto=name;peer.agent=pid;peer.ready=false
          this.notify(peer)
        }
        if(pid&&peer.ready)this.flush(peer)
      }
    }catch{ /* manual labels remain available */ }
    finally{this.scanning=false}
  }
  async flush(peer){
    const msg=peer.messages.find(m=>!m.read)
    const pid=peer.agent
    const available=()=>pid&&peer.agent===pid&&peer.ready&&!msg.read&&
      ['idle','done'].includes(peer.state)&&(!peer.override||peer.override==='idle')&&
      this.peers.get(peer.id)===peer
    if(!msg||peer.sending||!available())return
    peer.sending=true
    const current=async()=>{
      const found=await run('agents.py',[String(peer.pid)])
      return found[peer.pid]?.pid===pid&&this.peers.get(peer.id)===peer
    }
    try{
      if(!await current()||!available())return
      // A single PowerShell comment if the CLI exits during the handoff.
      const text=' # <nara from="'+msg.src+'"> '+msg.wire.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,' ')+' </nara>'
      const revision=peer.revision,menus=peer.menus
      peer.ready=false
      peer.shell.write('\x1b[200~'+text+'\x1b[201~')
      msg.read=true
      msg.delivery='draft'
      await new Promise(resolve=>setTimeout(resolve,350))
      if(await current()&&peer.revision===revision&&['idle','done'].includes(peer.state)&&
          (!peer.override||peer.override==='idle')&&peer.menus===menus){
        peer.ready=false
        peer.shell.write('\r')
        msg.delivery='submitted'
        peer.state='running'
      }
    }catch{ /* unread messages retry, a partial draft is never pasted twice */ }
    finally{
      peer.sending=false
      if(msg.delivery)this.update({...this.info(peer),submitted:msg.delivery==='submitted'})
    }
  }
  receive(socket){
    let data='',handled=false
    socket.setTimeout(9000,()=>socket.destroy())
    socket.setEncoding('utf8')
    socket.on('error',()=>socket.destroy())
    socket.on('data',async chunk=>{
      if(handled)return
      data+=chunk
      if(data.length>65536)return socket.destroy()
      if(!data.includes('\n'))return
      handled=true
      try{
        const {id,key,action,args}=JSON.parse(data)
        const peer=this.peers.get(id)
        ensure(peer&&peer.key===key,'unknown session')
        ensure(Array.isArray(args)&&args.every(x=>typeof x==='string'),'invalid arguments')
        socket.end(JSON.stringify(await this.command(peer,action,args)))
      }catch(e){socket.end(JSON.stringify({error:e.message}))}
    })
  }
  register(number){
    const id='n'+number
    const peer={id,key:randomUUID(),revision:0,state:'starting',auto:'',label:'',override:'',messages:[],menus:0}
    this.peers.set(id,peer)
    return {NARANUI_PIPE:this.pipe,NARANUI_ID:id,NARANUI_KEY:peer.key}
  }
  info(peer){
    return {id:peer.id,name:peer.label||peer.auto,auto:peer.auto,agent:peer.agent,state:peer.override||peer.state,
      override:peer.override,unread:peer.messages.filter(m=>!m.read).length,next:(this.seq.get(peer.id)||0)+1}
  }
  notify(peer){this.update(this.info(peer))}
  snapshot(){
    return {enabled:this.enabled,peers:[...this.peers.values()].map(p=>this.info(p)),history:this.history}
  }
  async command(peer,action,args){
    const [arg,...rest]=args
    switch(action){
      case 'ls':return {self:peer.id,a2a:this.enabled,peers:this.snapshot().peers}
      case 'name':{
        const label=args.join(' ').trim()
        ensure(label&&label.length<=32&&!/[\x00-\x1f]/.test(label),'invalid label')
        peer.label=label==='auto'?'':label
        break
      }
      case 'status':
        ensure([...states.slice(0,5),'auto'].includes(arg),'invalid status')
        peer.override=arg==='auto'?'':arg
        break
      case 'inbox':{
        ensure(!arg||arg==='--all','expected inbox or inbox --all')
        const messages=peer.messages.filter(m=>arg==='--all'||!m.read)
        for(const message of messages)message.read=true
        this.notify(peer)
        return {messages}
      }
      case 'send':return this.deliver(peer.id,arg,rest.join(' '))
      default:throw Error('unknown action')
    }
    this.notify(peer)
    return this.info(peer)
  }
  async deliver(src,dst,body){
    ensure(typeof body==='string'&&body.trim()&&body.length<=8192&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body),'invalid message')
    const peer=this.peers.get(src)
    const target=this.peers.get(dst)
    ensure(target&&src!==dst&&(src==='human'||peer),'invalid recipient or sender')
    const enabled=this.enabled
    const next=(this.seq.get(src)||0)+1
    const packed=enabled?await run('frame.py',[],{src,dst,seq:next,body}):{seq:next,wire:body}
    ensure(this.enabled===enabled&&this.peers.get(dst)===target&&this.peers.get(src)===peer,'session or mode changed')
    ensure((this.seq.get(src)||0)+1===next,'concurrent send, retry')
    if(target.messages.length>=100){
      const index=target.messages.findIndex(m=>m.read)
      ensure(index>=0,'recipient inbox full')
      target.messages.splice(index,1)
    }
    this.seq.set(src,packed.seq)
    const entry={src,dst,...packed,mode:enabled?'A2A/1.1':'text',read:false}
    target.messages.push(entry)
    this.history.push(entry)
    if(this.history.length>100)this.history.shift()
    this.notify(target)
    this.flush(target)
    return {dst,seq:packed.seq,mode:entry.mode}
  }
  close(){clearInterval(this.timer);this.server.close()}
}
module.exports={Broker,states}
