const {_electron}=require('playwright-core')
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const quit=require('./quit.cjs')
const root=path.resolve(__dirname,'..')
const profile=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'nara-history-'))
;(async()=>{
 const app=await _electron.launch({executablePath:require('electron'),args:[root,'--test-hidden','--project='+__dirname,'--user-data-dir='+profile]})
 try{
  const p=await app.firstWindow()
  const errors=[]
  p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
  p.setDefaultTimeout(8000)
  await p.waitForSelector('[data-status=idle]')
  // Feed synthetic history through the actual IPC and dialog, without starting models.
  await app.evaluate((_,root)=>{
   const {Broker}=process.getBuiltinModule('module').createRequire(root+'/workspace/main.cjs')('./bridge/broker.cjs')
   const original=Broker.prototype.snapshot
   const names=['나','Codex','Claude','Antigravity']
   const messages=['어젯밤에 바뀐 설계, 같이 확인해 줄래?','메시지를 보내는 중에 승인창이 뜨면 어떻게 돼?',
    '자동 제출을 멈추고 초안으로 남겨 둬.\n사용자가 직접 확인한 뒤 보낼 수 있어.','대기 중인 메시지에 시계 아이콘을 붙일게.']
   const history=Array.from({length:40},(_,i)=>{
    const j=i%4,display=i===1?'승인 테스트 <b>.*</b>':messages[j]
    return {src:j?'n'+j:'human',dst:'n'+(j%3+1),sender:names[j],recipient:names[j%3+1],seq:i+1,
     at:Date.now(),mode:'text',display,wire:display,read:i!==39}
   })
   Broker.prototype.snapshot=function(){return {...original.call(this),history}}
  },root)
  const capture=async name=>{
   if(!process.env.NARA_PREVIEW)return
   await p.evaluate(()=>document.querySelector('#mailSearch').getAnimations().forEach(a=>a.finish()))
   const rect=await p.locator('#mailbox').boundingBox()
   await p.waitForTimeout(350)
   const img=await app.evaluate(async({BrowserWindow},rect)=>{
    const contents=BrowserWindow.getAllWindows()[0].webContents
    await contents.capturePage()
    await new Promise(r=>setTimeout(r,350))
    return (await contents.capturePage(rect)).toPNG().toString('base64')
   },Object.fromEntries(Object.entries(rect).map(([key,value])=>[key,Math.round(value)])))
   fs.writeFileSync(path.join(root,'.dev/local/'+name+'.png'),Buffer.from(img,'base64'))
  }
  const ctrlF=()=>p.keyboard.press('Control+f')
  await p.evaluate(()=>{window.keys=[];sessions.get(1).term.onData(d=>window.keys.push(d))})
  await ctrlF()
  await p.waitForFunction(()=>window.keys.includes('\x06'))
  await require('./settings.cjs')(p,'#mail')
  await p.waitForSelector('#history article:nth-of-type(40)')
  assert.equal(await p.locator('#mailbox.bubble .me').count(),10)
  assert.equal(await p.locator('#history article:nth-of-type(2) .meta').innerText().then(t=>t.replace(/\s+/g,' ').trim()),'Codex · n1 Claude · n2')
  await capture('bubbles')
  const top=()=>p.locator('#history').evaluate(el=>[el.getBoundingClientRect().top,el.scrollTop,el.clientHeight])
  const before=await top()
  await ctrlF()
  await p.waitForSelector('#mailQuery:focus')
  await p.fill('#mailQuery','승인')
  await p.waitForSelector('.result mark')
  assert.deepEqual(await top(),before)
  assert.equal(await p.locator('#history mark').count(),10)
  assert.equal(await p.locator('.result mark').first().evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 225, 107)')
  await p.click('.result:first-child')
  assert((await top())[1]<before[1])
  assert(await p.locator('article.current').textContent().then(t=>t.includes('테스트')))
  await p.keyboard.press('Enter')
  assert.equal(await p.getAttribute('article.current','data-key'),'n1/6')
  await p.keyboard.press('Shift+Enter')
  assert.equal(await p.getAttribute('article.current','data-key'),'n1/2')
  await p.fill('#mailQuery','.*')
  assert.equal(await p.locator('.result').count(),1)
  assert.equal(await p.locator('#history .text b').count(),0)
  await p.keyboard.press('Escape')
  assert(await p.isVisible('#mailbox'))
  assert(!await p.isVisible('#mailSearch'))
  await p.click('#mailView')
  await p.waitForSelector('#mailbox.stream')
  await p.click('#mailFind')
  await p.fill('#mailQuery','초안')
  await capture('history-search')
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(800,540))
  await p.waitForFunction(()=>window.innerHeight<600)
  await p.click('.result:first-child')
  const visible=await p.evaluate(()=>{
    const mark=document.querySelector('article.current mark').getBoundingClientRect()
    return mark.top>=document.querySelector('#mailSearch').getBoundingClientRect().bottom&&
      mark.bottom<=document.querySelector('#history').getBoundingClientRect().bottom
  })
  assert(visible)
  await p.click('#findClose')
  await p.selectOption('#mailFilter','waiting')
  assert.equal(await p.locator('#history article').count(),1)
  await p.keyboard.press('Escape')
  await p.waitForSelector('#mailbox',{state:'hidden'})
  await require('./settings.cjs')(p,'#mail')
  await p.waitForSelector('#mailbox.stream article')
  await p.click('#mailClose')
  await p.waitForSelector('.xterm-helper-textarea:focus')
  await ctrlF()
  await p.waitForFunction(()=>window.keys.filter(k=>k==='\x06').length===2)
  assert.deepEqual(errors,[])
  console.log('PASS history views, filter, overlay, literal search, jump, keyboard scope')
 }finally{await quit(app)}
})().finally(()=>fs.rmSync(profile,{recursive:true,maxRetries:8,retryDelay:200}))
