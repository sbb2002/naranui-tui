// Answer the close confirmation, so a test that fails mid-command cannot hang. choice: 0 stays, 1 ends every terminal, 2 keeps them.
const answer=(app,choice)=>app.evaluate(({ipcMain,BrowserWindow},choice)=>{
  const web=BrowserWindow.getAllWindows()[0].webContents,send=web.constructor.prototype.send
  const say=()=>ipcMain.emit('answer',{senderFrame:web.mainFrame},choice)
  globalThis.asked=0
  web.send=(name,...rest)=>{
    if(name!=='ask')return send.call(web,name,...rest)
    asked++
    setImmediate(say)
  }
  say() // a question that is open already
},choice)
module.exports=async app=>{
  await answer(app,1).catch(()=>{})
  await app.close()
}
module.exports.answer=answer
