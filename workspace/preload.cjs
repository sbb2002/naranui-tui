const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('host',{
  project:choose=>ipcRenderer.invoke('project',choose),
  cycle:fn=>ipcRenderer.on('cycle',(_,step)=>fn(step)),
  shell:(...args)=>ipcRenderer.send('shell',...args),
  output:fn=>ipcRenderer.on('output',(_, ...args)=>fn(...args)),
  peer:fn=>ipcRenderer.on('peer',(_,info)=>fn(info)),
  messages:(...args)=>ipcRenderer.invoke('messages',...args),
  toggle:fn=>ipcRenderer.on('toggle',()=>fn()),
  reveal:fn=>ipcRenderer.on('reveal',(_,id)=>fn(id))
})
