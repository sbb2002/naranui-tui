const {_electron}=require('playwright-core')
const quit=require('./quit.cjs')
const assert=require('node:assert/strict')
const path=require('node:path')
async function open(){
  const app=await _electron.launch({executablePath:require('electron'),args:[path.resolve(__dirname,'..'),'--test-hidden','--project='+__dirname],timeout:20000})
  const p=await app.firstWindow()
  p.setDefaultTimeout(15000)
  // Windows asks only when the page cannot.
  await app.evaluate(({dialog})=>{
    globalThis.plain=[]
    dialog.showMessageBox=async(_win,options)=>{plain.push(options);return {response:1}}
  })
  await p.waitForSelector('[data-tab="1"][data-status=idle]')
  let ended=false
  const exited=new Promise(resolve=>app.process().once('exit',()=>{ended=true;resolve(true)}))
  return {app,p,quit:()=>ended||quit(app),
    close:()=>app.evaluate(({BrowserWindow})=>{BrowserWindow.getAllWindows()[0].close()}).catch(()=>{}),
    names:()=>p.locator('#leave button').evaluateAll(all=>all.map(b=>b.firstChild.data)),
    asks:()=>p.locator('#leave[open]').waitFor(),
    plain:()=>app.evaluate(()=>plain),
    answer:name=>p.locator('#leave button',{hasText:name}).first().click(),
    gone:()=>Promise.race([exited,new Promise(resolve=>setTimeout(resolve,10000,false))])}
}
async function busy(){
  const t=await open()
  try{
    await t.p.click('[data-session="1"]')
    await t.p.keyboard.type('Start-Sleep 6; echo ("still"+"alive")')
    await t.p.keyboard.press('Enter')
    await t.p.waitForSelector('[data-tab="1"][data-status=running]')
    await t.close();await t.close();await t.asks()
    const native=process.env.NARANUI_BACKEND==='native'
    assert.deepEqual(await t.names(),native?['종료','취소']:['유지하고 닫기','모두 종료','취소'])
    assert.match(await t.p.textContent('#leaveTitle'),/작업 중인 터미널 1개/)
    assert.equal(await t.p.evaluate(()=>document.activeElement.textContent),'취소') // Enter must not end anything
    // The job ends while the question is open: closing again must not skip it.
    await t.p.locator('[data-session="1"]').getByText('stillalive',{exact:true}).waitFor()
    await t.p.waitForSelector('[data-tab="1"][data-status=done]')
    await t.close()
    assert.ok(await t.p.isVisible('#leave'))
    await t.p.keyboard.press('Escape')
    await t.p.locator('#leave').waitFor({state:'hidden'})
    await t.p.keyboard.type('Start-Sleep 60')
    await t.p.keyboard.press('Enter')
    await t.p.waitForSelector('[data-tab="1"][data-status=running]')
    await t.close();await t.asks()
    await t.p.waitForTimeout(2300) // the page took the question: Windows does not ask as well
    assert.deepEqual(await t.plain(),[])
    await t.answer(native?'종료':'모두 종료')
    assert(await t.gone(),'app must exit after confirmation')
  }finally{await t.quit()}
}
async function idle(){
  const t=await open()
  try{
    await t.close()
    if(process.env.NARANUI_BACKEND!=='native'){
      await t.asks()
      await t.answer('모두 종료')
    }
    assert(await t.gone(),'idle window should close after terminal decision')
  }finally{await t.quit()}
}
// A page that hangs cannot ask. The window must close all the same.
async function hung(){
  if(process.env.NARANUI_BACKEND==='native')return
  const t=await open()
  try{
    await t.p.evaluate(()=>{setTimeout(()=>{for(;;);},50)})
    await t.p.waitForTimeout(200).catch(()=>{})
    await t.close()
    assert(await t.gone(),'Windows must ask for a page that hangs')
  }finally{await t.quit()}
}
Promise.all([busy(),idle(),hung()]).then(()=>console.log('PASS close confirmation'))
