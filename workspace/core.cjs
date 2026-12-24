// Herdr Core adapter. Each Session looks like a node-pty process, so the broker and UI stay unchanged.
// Protocol: https://github.com/herdrdev/herdr-core/blob/v0.1.23/schema/README.md
const {spawn}=require('node:child_process')
const {EventEmitter}=require('node:events')
const {StringDecoder}=require('node:string_decoder')
const {join}=require('node:path')
const DATA=0,CREDIT=1,CLOSE=2,RESIZE=3
const NEEDED=['terminal.run','terminal.list','terminal.attach','terminal.kill','events.subscribe','server.status','server.stop']
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b}
const sleep=ms=>new Promise(done=>setTimeout(done,ms))
// These variables belong to the app's private core. They must not redirect hc, git or other tools in a terminal.
const PRIVATE=['XDG_STATE_HOME','XDG_CONFIG_HOME']
const CLEAN=`Remove-Item Env:HC_*;foreach($n in '${PRIVATE.join("','")}'){$v=[Environment]::GetEnvironmentVariable($n,'User');if(!$v){$v=[Environment]::GetEnvironmentVariable($n,'Machine')};[Environment]::SetEnvironmentVariable($n,$v)};Remove-Variable n,v`

class Session{
  constructor(core,number,spec){Object.assign(this,{core,number,spec,cols:80,rows:24,pid:0,address:'',channel:0,turn:0,ended:false,status:''})}
  onData(fn){this.data=fn}
  onExit(fn){this.exit=fn}
  // False means the bytes were not handed to the core, so the caller must not report them as sent.
  write(text){return !!this.channel&&this.core.frame(this.channel,DATA,Buffer.from(text))}
  resize(cols,rows){
    Object.assign(this,{cols,rows})
    if(!this.channel)return
    const size=Buffer.alloc(4)
    size.writeUInt16LE(cols,0);size.writeUInt16LE(rows,2)
    this.core.frame(this.channel,RESIZE,size)
  }
  finish(exitCode,reason){
    if(this.ended)return
    this.ended=true;this.channel=0;this.pid=0
    this.core.sessions.delete(this)
    this.exit?.({exitCode,reason})
  }
  // Ends the program. Closing the app without this leaves it running.
  async kill(){
    this.killed=true
    // Resolves only when the program is known to have ended. While disconnected it waits for the next connection.
    for(;!this.ended;await sleep(100)){
      if(!this.core.connected)continue
      await this.starting
      if(this.ended||!this.address)continue
      try{await this.core.call('terminal.kill',{terminal:this.address})}
      catch(e){
        if(e.disconnected)continue
        if(e.kind!=='not_found')throw e // it is removed as soon as it ends
      }
      this.finish(null,'killed')
    }
  }
}

class Core extends EventEmitter{
  constructor({exe,home,session='naranui',labels={}}){
    super()
    Object.assign(this,{exe,labels,sessions:new Set(),connected:false,closing:false})
    this.env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(?:HC_|XDG_|ELECTRON_|NARANUI_)/i.test(k)))
    Object.assign(this.env,{HC_SESSION:session,XDG_STATE_HOME:join(home,'state'),XDG_CONFIG_HOME:join(home,'config')})
  }
  async connect(){
    const child=spawn(this.exe,['connect'],{env:this.env,windowsHide:true})
    const waiting=new Map(),channels=new Map()
    let buffer=Buffer.alloc(0),framed=false,id=0,why=''
    const down=error=>{
      if(this.child!==child)return
      this.child=null
      const was=this.connected
      this.connected=false
      for(const w of waiting.values())w.reject(Object.assign(error,{disconnected:true}))
      waiting.clear()
      for(const s of this.sessions)s.channel=0
      if(was&&!this.closing){this.emit('down');this.recover()}
    }
    this.child=child
    child.on('error',down)
    child.on('close',()=>down(Error('Herdr Core disconnected'+(why?': '+why:''))))
    child.stdin.on('error',()=>{})
    child.stderr.on('data',d=>{why=(why+d).trim().slice(-300)})
    this.channels=channels
    this.frame=(channel,kind,payload)=>{
      if(this.child!==child||!child.stdin.writable)return false
      const head=Buffer.alloc(9)
      head.writeUInt32LE(channel,0);head[4]=kind;head.writeUInt32LE(payload.length,5)
      child.stdin.write(Buffer.concat([head,payload]))
      return true
    }
    // onResult runs before the next frame is read: stream frames can follow the reply in the same chunk.
    this.call=(method,params={},onResult)=>new Promise((resolve,reject)=>{
      if(this.child!==child)return reject(Object.assign(Error('Herdr Core disconnected'),{disconnected:true}))
      waiting.set(++id,{resolve,reject,onResult})
      const text=JSON.stringify({jsonrpc:'2.0',id,method,params})
      if(framed)this.frame(0,DATA,Buffer.from(text))
      else child.stdin.write(text+'\n')
    })
    const reply=message=>{
      const w=waiting.get(message.id)
      if(!w)return
      waiting.delete(message.id)
      if(message.error)return w.reject(Object.assign(Error(message.error.message),{kind:message.error.data?.kind}))
      if(message.result.framed)framed=true
      w.onResult?.(message.result)
      w.resolve(message.result)
    }
    child.stdout.on('data',chunk=>{
      buffer=buffer.length?Buffer.concat([buffer,chunk]):chunk
      try{
        for(;;){
          if(!framed){
            const end=buffer.indexOf(10)
            if(end<0)return
            const line=buffer.subarray(0,end)
            buffer=buffer.subarray(end+1)
            reply(JSON.parse(line))
            continue
          }
          if(buffer.length<9)return
          const channel=buffer.readUInt32LE(0),kind=buffer[4],length=buffer.readUInt32LE(5)
          if(length>16777216)throw Error('oversized frame')
          if(buffer.length<9+length)return
          const payload=buffer.subarray(9,9+length)
          buffer=buffer.subarray(9+length)
          if(!channel){if(kind===DATA)reply(JSON.parse(payload));continue}
          if(kind===DATA)this.frame(channel,CREDIT,u32(length))
          channels.get(channel)?.(kind,payload)
          if(kind===CLOSE)channels.delete(channel)
        }
      }catch(error){why=error.message;child.kill()}
    })
    const timer=setTimeout(()=>{why='no answer in 15s';child.kill()},15000)
    try{
      const hello=await this.call('hello',{generation:1,framed:true})
      const missing=NEEDED.filter(m=>!hello.methods.includes(m))
      if(hello.generation!==1||!hello.framed||missing.length||!['attach','events'].every(f=>hello.features.includes(f)))
        throw Error(`Herdr Core ${hello.version} is not compatible`+(missing.length?': '+missing.join(', '):''))
      this.version=hello.version
      let text=''
      const decoder=new StringDecoder('utf8')
      await this.call('events.subscribe',{labels:this.labels},({channel})=>channels.set(channel,(kind,payload)=>{
        if(kind===CLOSE)return child.kill()
        const lines=(text+decoder.write(payload)).split('\n')
        text=lines.pop()
        for(const line of lines)if(line)this.event(JSON.parse(line))
      }))
      this.connected=true
    }catch(error){child.kill();throw error}
    finally{clearTimeout(timer)}
  }
  event({method,params}){
    if(method==='missed')for(const t of params.terminals)this.report(t.address,t)
    if(method==='event'&&params.type==='status')this.report(params.terminal,params.data)
  }
  report(address,{status,records}){
    const s=[...this.sessions].find(s=>s.address===address)
    if(!s)return
    // A question can arrive as its own record (Codex: id=startup/trust) while the main one says nothing.
    s.status=Object.values(records||{}).some(r=>r.state==='blocked')?'blocked':status?.state||''
    this.emit('status',s)
  }
  async list(labels=this.labels){return (await this.call('terminal.list',{labels})).terminals.filter(t=>t.state==='live')}
  // Starts a program, or joins the one already running under this number.
  open(number,spec){
    const s=new Session(this,number,spec)
    this.sessions.add(s)
    this.begin(s)
    return s
  }
  // Only the latest attempt may own a session: a reconnect can overlap an older retry.
  begin(s){s.starting=this.start(s,++s.turn)}
  async start(s,turn){
    const labels={...this.labels,n:String(s.number)}
    try{
      let found=(await this.list(labels))[0]
      if(!found&&s.spec&&!s.killed){
        const {argv,cwd,env,dir}=s.spec
        s.spec=null // never run it twice: from here on a reconnect only looks for it
        // The core stores env on disk as plain text. Pass only what a terminal needs, never process.env.
        found=await this.call('terminal.run',{argv,cwd,env,labels:{...labels,...dir&&{dir}},rm:true,no_parent:true,no_notify:true,size:{cols:s.cols,rows:s.rows}})
      }
      if(s.turn!==turn||s.ended)return
      if(!found)return s.finish(null,'lost')
      s.address=found.address;s.pid=found.pid||0
      if(!s.killed)await this.attach(s,turn)
    }catch(error){
      if(error.disconnected||s.turn!==turn)return // recover() looks for it again
      s.finish(null,error.message)
    }
  }
  async attach(s,turn){
    while(s.turn===turn&&!s.ended&&!s.killed){
      try{
        const decoder=new StringDecoder('utf8')
        const {terminal}=await this.call('terminal.attach',{terminal:s.address,cols:s.cols,rows:s.rows,history:5000},({channel})=>{
          if(s.turn!==turn||s.ended)return this.frame(channel,CLOSE,Buffer.alloc(0))
          s.channel=channel
          s.data?.('\x1bc') // the paint that follows replaces the whole screen
          this.channels.set(channel,(kind,payload)=>{
            if(s.channel!==channel)return
            if(kind===DATA)s.data?.(decoder.write(payload))
            if(kind!==CLOSE)return
            s.channel=0
            this.emit('detached',s)
            let end={}
            try{end=JSON.parse(payload)}catch{}
            // Anything else is a dropped stream; the program may still be running.
            if(['exited','killed','server_stop','host_shutdown','holder_lost','stopped_by_restart'].includes(end.reason))s.finish(end.exit_code,end.reason)
            else sleep(300).then(()=>{if(s.turn===turn&&!s.ended&&this.connected)this.begin(s)})
          })
        })
        if(s.turn!==turn||s.ended)return
        s.pid=terminal.pid||0
        this.report(s.address,terminal)
        s.resize(s.cols,s.rows)
        this.emit('attached',s)
        return
      }catch(error){
        // spawn_pending: it may already be running, so ask again instead of starting another one.
        if(error.kind!=='unavailable'||s.killed)throw error
        await sleep(700)
      }
    }
  }
  async recover(){
    for(let wait=300;!this.closing;wait=Math.min(5000,wait*2)){
      await sleep(wait)
      if(this.closing)return
      try{await this.connect()}catch{continue}
      for(const s of this.sessions)this.begin(s)
      return this.emit('up')
    }
  }
  // Leaves programs running, unless none are left: then the core stops too.
  async close(){
    this.closing=true
    try{if((await this.call('server.status')).live===0)await this.call('server.stop')}catch{}
    this.child?.kill()
  }
}
module.exports={Core,CLEAN}
