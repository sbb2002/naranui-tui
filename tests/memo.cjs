// The whole way of a memo: written in the 설계도, kept in the project, read and answered with nara in a terminal.
const {_electron}=require('playwright-core')
const quit=require('./quit.cjs')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
;(async()=>{
const root=fs.realpathSync.native(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'nara-memo-')))
fs.mkdirSync(path.join(root,'.dev'))
fs.writeFileSync(path.join(root,'.dev','pipeline.json'),JSON.stringify({name:'memo',nodes:{a:{id:'a',name:'걷기',note:'n',status:'done'},b:{id:'b',name:'달리기',note:'n',status:'planned'}},
  features:[{id:'f',name:'이동',paths:[{label:'기본',steps:['a','b']}]}]}))
const saved=()=>JSON.parse(fs.readFileSync(path.join(root,'.dev','notes.json'),'utf8')).notes
const app=await _electron.launch({executablePath:require('electron'),args:[path.resolve(__dirname,'..'),'--test-hidden','--project='+root],timeout:20000})
try{
  const p=await app.firstWindow()
  p.setDefaultTimeout(12000)
  const errors=[];p.on('pageerror',e=>errors.push(e.message))
  await p.waitForSelector('[data-tab="1"][data-status=idle]')
  const gui=p.frameLocator('.plan:not([hidden])')
  const click=l=>l.evaluate(e=>e.click()) // a mouse injected into a hidden window sometimes loses the click
  await click(gui.locator('.graph-node[data-node-id=a]').first())
  const body='<img src=x onerror=alert(1)> 천천히'
  await gui.locator('#newNoteBody').fill(body)
  await click(gui.locator('.note-card button[type=submit]'))
  await gui.locator('#drawer').getByText(body).waitFor()
  assert.deepEqual([saved().a[0].body,saved().a[0].author],[body,'사람'])
  assert.equal(await gui.locator('#drawer img').count(),0)

  // A draft survives a memo that an agent adds meanwhile.
  await gui.locator('#newNoteBody').fill('쓰는 중')
  await p.evaluate(()=>sessions.get(1).term.focus())
  await p.keyboard.type('nara note a agent-checked');await p.keyboard.press('Enter')
  await gui.locator('#drawer').getByText('agent-checked').waitFor()
  assert.equal(await gui.locator('#newNoteBody').inputValue(),'쓰는 중')
  assert.equal(saved().a.length,2)

  // A file that cannot be read is reported and kept, and so is the draft.
  const file=path.join(root,'.dev','notes.json')
  fs.writeFileSync(file,'{broken')
  await gui.getByText(/notes\.json/).first().waitFor()
  await click(gui.locator('.note-card button[type=submit]'))
  await p.waitForTimeout(800)
  assert.equal(await gui.locator('#newNoteBody').inputValue(),'쓰는 중')
  assert.equal(fs.readFileSync(file,'utf8'),'{broken')

  await click(gui.locator('#historyBtn'))
  await p.locator('#mailbox[open]').waitFor()
  assert.deepEqual(errors,[])
  console.log('PASS memo, agent answer, draft, broken file, history')
}finally{await quit(app);fs.rmSync(root,{recursive:true,force:true,maxRetries:8,retryDelay:200})}
})()
