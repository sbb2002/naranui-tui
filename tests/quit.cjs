// Answer the close confirmation, so a test that fails mid-command cannot hang.
module.exports=async app=>{
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1})}).catch(()=>{})
  await app.close()
}
