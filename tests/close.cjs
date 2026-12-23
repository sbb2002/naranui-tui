const {_electron}=require('playwright-core')
const quit=require('./quit.cjs')
const assert=require('node:assert/strict')
const path=require('node:path')
async function open(){
  const app=await _electron.launch({executablePath:require('electron'),args:[path.resolve(__dirname,'..'),'--test-hidden','--project='+__dirname],timeout:20000})
  const p=await app.firstWindow()
  p.setDefaultTimeout(15000)
  await app.evaluate(({dialog})=>{
    globalThis.asked=[]
    dialog.showMessageBox=(_win,options)=>new Promise(resolve=>asked.push({options,resolve}))
  })
  await p.waitForSelector('[data-tab="1"][data-status=idle]')
  let ended=false
  const exited=new Promise(resolve=>app.process().once('exit',()=>{ended=true;resolve(true)}))
  return {app,p,quit:()=>ended||quit(app),
    close:()=>app.evaluate(({BrowserWindow})=>{BrowserWindow.getAllWindows()[0].close()}).catch(()=>{}),
    count:()=>app.evaluate(()=>asked.length),
    answer:response=>app.evaluate((_,r)=>{asked.at(-1).resolve({response:r})},response).catch(()=>{}),
    gone:()=>Promise.race([exited,new Promise(resolve=>setTimeout(resolve,10000,false))])}
}
async function busy(){
  const t=await open()
  try{
    await t.p.click('[data-session="1"]')
    await t.p.keyboard.type('Start-Sleep 6; echo ("still"+"alive")')
    await t.p.keyboard.press('Enter')
    await t.p.waitForSelector('[data-tab="1"][data-status=running]')
    await t.close();await t.close()
    assert.equal(await t.count(),1)
    const options=await t.app.evaluate(()=>asked[0].options)
    assert.deepEqual(options.buttons,process.env.NARANUI_BACKEND==='native'?['취소','종료']:['취소','모두 종료','유지하고 닫기'])
    assert.equal(options.defaultId,0);assert.equal(options.cancelId,0)
    // The job ends while the question is open: closing again must not skip it.
    await t.p.locator('[data-session="1"]').getByText('stillalive',{exact:true}).waitFor()
    await t.p.waitForSelector('[data-tab="1"][data-status=done]')
    await t.close()
    assert.equal(await t.count(),1)
    await t.answer(0)
    await t.p.keyboard.type('Start-Sleep 60')
    await t.p.keyboard.press('Enter')
    await t.p.waitForSelector('[data-tab="1"][data-status=running]')
    await t.close()
    assert.equal(await t.count(),2)
    await t.answer(1)
    assert(await t.gone(),'app must exit after confirmation')
  }finally{await t.quit()}
}
async function idle(){
  const t=await open()
  try{
    await t.close()
    if(process.env.NARANUI_BACKEND!=='native'){
      assert.equal(await t.count(),1)
      await t.answer(1)
    }
    assert(await t.gone(),'idle window should close after terminal decision')
  }finally{await t.quit()}
}
Promise.all([busy(),idle()]).then(()=>console.log('PASS close confirmation'))
