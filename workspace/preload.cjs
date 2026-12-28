const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('host',{
  setup:(action,options)=>ipcRenderer.invoke('setup',action,options),
  project:choose=>ipcRenderer.invoke('project',choose),
  review:(...args)=>ipcRenderer.invoke('review',...args),
  plan:(dir,pick,within)=>ipcRenderer.invoke('plan',dir,pick,within),
  branch:dir=>ipcRenderer.invoke('branch',dir),
  where:id=>ipcRenderer.invoke('where',id),
  cycle:fn=>ipcRenderer.on('cycle',(_,step)=>fn(step)),
  shell:(...args)=>ipcRenderer.send('shell',...args),
  output:fn=>ipcRenderer.on('output',(_, ...args)=>fn(...args)),
  peer:fn=>ipcRenderer.on('peer',(_,info)=>fn(info)),
  messages:(...args)=>ipcRenderer.invoke('messages',...args),
  clip:text=>ipcRenderer.invoke('clip',text),
  toggle:fn=>ipcRenderer.on('toggle',()=>fn()),
  ask:fn=>ipcRenderer.on('ask',(_,question)=>fn(question)),
  answer:choice=>ipcRenderer.send('answer',choice),
  reveal:fn=>ipcRenderer.on('reveal',(_,id)=>fn(id)),
  verifySubmit:fn=>ipcRenderer.on('verify-submit',(_,req)=>fn(req)),
  verifyResult:(token,verdict)=>ipcRenderer.send('verify-result',token,verdict)
})
