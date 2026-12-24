// Several projects in one window: the list on the left, switching, what each project shows, closing one.
const {_electron}=require('playwright-core')
const quit=require('./quit.cjs')
const assert=require('node:assert/strict')
const path=require('node:path'),fs=require('node:fs'),os=require('node:os')
const base=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'nara 목록-')))
const one=path.join(base,'one')
fs.mkdirSync(path.join(one,'.git'),{recursive:true})
fs.writeFileSync(path.join(one,'.git/HEAD'),'ref: refs/heads/topic/a\n')
// A project above both. It belongs to neither, so it must never show up.
fs.mkdirSync(path.join(base,'.dev'))
fs.writeFileSync(path.join(base,'.dev/pipeline.json'),JSON.stringify({name:'above',features:[{id:'F',name:'F',paths:[{label:'P',steps:['x']}]}],nodes:{x:{id:'x',name:'x',note:'n',status:'planned'}}}))
;(async()=>{
const app=await _electron.launch({executablePath:require('electron'),args:[path.resolve(__dirname,'..'),'--test-hidden','--project='+one],timeout:20000})
try{
  const p=await app.firstWindow()
  p.setDefaultTimeout(12000)
  const errors=[];p.on('pageerror',e=>errors.push(e.message))
  const until=async(what,check)=>{for(const end=Date.now()+12000;!await check();await p.waitForTimeout(60))if(Date.now()>end)throw Error('timeout: '+what)}
  const run=async text=>{await p.keyboard.type(text);await p.keyboard.press('Enter')}
  const row=name=>p.locator('.project',{has:p.locator('.name').getByText(name,{exact:true})})
  const state=(name,value)=>until(name+' '+value,async()=>await row(name).getAttribute('data-status')===value)
  const tabs=()=>p.locator('[data-tab]').evaluateAll(all=>all.map(e=>Number(e.dataset.tab)))
  await app.evaluate(({dialog})=>{globalThis.dialogs=0;dialog.showOpenDialog=async()=>{dialogs++;return {filePaths:[]}}})

  await state('one','idle')
  await until('the branch',async()=>await row('one').locator('.branch').textContent()==='topic/a')

  // A new project joins this window. Its name and place come from the popup, without a folder dialog.
  await p.click('#project');await p.click('[data-project=create]')
  await p.fill('#projectName','둘');await p.fill('#projectPlace',base)
  await p.click('#finishProject')
  await p.waitForSelector('[data-tab="2"][data-status=idle]')
  const two=path.join(base,'둘')
  assert.equal(await app.evaluate(()=>dialogs),0)
  assert(fs.existsSync(path.join(two,'.dev/pipeline.json')))
  assert.equal(await p.evaluate(()=>sessions.get(2).cwd),two)
  assert.deepEqual(await p.locator('.project .name').allTextContents(),['one','둘'])
  assert.deepEqual(await tabs(),[2])
  await p.waitForSelector('.plan:not([hidden])')

  // The next new project starts next to the last one.
  await p.click('#project');await p.click('[data-project=create]')
  assert.equal(await p.inputValue('#projectPlace'),base)
  await p.click('#cancelProject')

  // Going back shows only the first project's terminals and layout, and nothing of the project above it.
  await row('one').locator('.select').click()
  assert.deepEqual(await tabs(),[1])
  assert.equal(await p.locator('[data-session="1"]').isVisible(),true)
  assert.equal(await p.locator('[data-session="2"]').isVisible(),false)
  await p.waitForTimeout(500)
  assert.deepEqual(await p.evaluate(()=>[visible,plans[0].root]),[false,undefined])

  // The list tells what happens in a project that is not on screen.
  await run('Read-Host "Continue [y/n]"')
  await state('one','needs')
  await row('둘').locator('.select').click()
  await p.waitForSelector('.plan:not([hidden])')
  assert.equal(await row('one').getAttribute('data-status'),'needs')
  assert.equal(await row('one').locator('.status').textContent(),'Needs you')
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.send('reveal',1)) // a click on its alert
  await until('the alert to switch the project',async()=>(await tabs())[0]===1)
  await run('y; Start-Sleep -Milliseconds 1500')
  await row('둘').locator('.select').click()
  await state('one','done')

  // Agents can tell which addresses belong to their own project.
  await run('(nara ls | ConvertFrom-Json).peers | % { $_.id+"="+$_.sameProject+";" }')
  const text=()=>p.evaluate(()=>{const b=sessions.get(2).term.buffer.active;return Array.from({length:b.length},(_,i)=>b.getLine(i).translateToString(true)).join('\n')})
  await until('the projects in nara ls',async()=>/n1=False;\s+n2=True;/.test(await text()))

  // Opening a project that is already open only brings it to the front.
  await app.evaluate(({dialog},dir)=>{dialog.showOpenDialog=async()=>({filePaths:[dir]})},one)
  await p.click('#project');await p.click('[data-project=open]')
  await until('the open project',async()=>(await tabs())[0]===1)
  assert.equal(await p.evaluate(()=>sessions.size),2)

  // A project that ends in the background leaves the screen and the focus alone. Closing the last one leads to the start.
  await p.evaluate(()=>{document.getElementById('gui').focus();host.shell('write',2,'exit\r')})
  await until('the project to leave the list',async()=>await p.locator('.project').count()===1)
  assert.deepEqual(await tabs(),[1])
  assert.equal(await p.evaluate(()=>sessions.get(1).ended),undefined)
  // The same with ×: the terminal in front takes the keys again.
  await app.evaluate(({dialog},dir)=>{dialog.showOpenDialog=async()=>({filePaths:[dir]})},two)
  await p.click('#project');await p.click('[data-project=open]');await p.waitForSelector('[data-tab="3"][data-status=idle]')
  await row('one').locator('.select').click()
  await row('둘').locator('.end').click();await p.click('#confirmClose [value=close]')
  await until('the project to close',async()=>await p.locator('.project').count()===1)
  assert(await p.evaluate(()=>focus===1&&document.activeElement===sessions.get(1).term.textarea))

  await p.click('.strip .add');await p.waitForSelector('[data-tab="4"][data-status=idle]')
  await row('one').locator('.end').click()
  assert.match(await p.textContent('#closeTitle'),/^one 프로젝트 닫기 · 터미널 2개$/)
  await p.click('#confirmClose [value=cancel]')
  assert.equal(await p.evaluate(()=>sessions.size),2)
  await row('one').locator('.end').click();await p.click('#confirmClose [value=close]')
  await p.waitForSelector('#launcher[open]')
  assert.equal(await p.locator('#side').isVisible(),false)
  assert.deepEqual(errors,[])
  console.log('PASS project list, popup without a dialog, switching, states, nara ls, close')
}finally{await quit(app);await fs.promises.rm(base,{recursive:true,force:true,maxRetries:5,retryDelay:300})}
})().catch(e=>{console.error(e);process.exit(1)})
