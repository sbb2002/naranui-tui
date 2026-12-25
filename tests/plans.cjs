// The 설계도 follows the focused terminal's folder; extra tabs show other projects.
const {_electron}=require('playwright-core')
const quit=require('./quit.cjs')
const assert=require('node:assert/strict')
const path=require('node:path'),fs=require('node:fs'),os=require('node:os')
const make=(name,first)=>{
  const root=path.join(base,name)
  fs.mkdirSync(path.join(root,'.dev'),{recursive:true});fs.mkdirSync(path.join(root,'src'))
  if(first)write(root,first)
  return root
}
const write=(root,...names)=>fs.writeFileSync(path.join(root,'.dev/pipeline.json'),JSON.stringify({name:path.basename(root),
  features:[{id:'F',name:'Flow',question:'?',paths:[{label:'Path',steps:names}]}],
  nodes:Object.fromEntries(names.map(id=>[id,{id,name:id,file:'a.py',anchor:'x',note:'n',kind:'AST',start:1,end:2,digest:'a'.repeat(64)}]))}))
const base=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'nara 설계-')))
const main=make('본체','alpha'),tree=make('worktree','beta'),bare=make('bare')
const fresh=path.join(base,'fresh')
fs.mkdirSync(path.join(base,'none'));fs.mkdirSync(fresh)
;(async()=>{
const app=await _electron.launch({executablePath:require('electron'),args:[path.resolve(__dirname,'..'),'--test-hidden','--project='+os.homedir()],timeout:20000})
try{
  const p=await app.firstWindow()
  p.setDefaultTimeout(12000)
  const errors=[];p.on('pageerror',e=>errors.push(e.message))
  const until=async(what,check)=>{for(const end=Date.now()+12000;!await check();await p.waitForTimeout(60))if(Date.now()>end)throw Error('timeout: '+what)}
  const choose=dir=>app.evaluate(({dialog},dir)=>{dialog.showOpenDialog=async(_w,o)=>{globalThis.from=o.defaultPath;return {filePaths:dir?[dir]:[]}}},dir)
  const run=async text=>{await p.keyboard.type(text);await p.keyboard.press('Enter')}
  const block=name=>p.frameLocator('.plan:not([hidden])').locator('[data-node-id="'+name+'"]').first().waitFor()
  const tabs=()=>p.evaluate(()=>[...document.querySelectorAll('.strip:not([data-active]) .select')].map(b=>b.textContent))

  // Starts in the home folder with terminals only.
  await p.waitForSelector('[data-tab="1"][data-status=idle]')
  assert.equal(await p.evaluate(()=>sessions.get(1).cwd),os.homedir())
  assert.equal(await p.evaluate(()=>visible),false)

  // cd into a project, even below its root, opens its diagram without taking the focus.
  await run(`cd '${path.join(main,'src')}'`)
  await block('alpha')
  assert.deepEqual(await tabs(),['설계도본체'])
  assert.equal(await p.evaluate(()=>document.activeElement===sessions.get(1).term.textarea),true)

  // A published change appears after the next prompt, in the same frame.
  await p.evaluate(()=>{document.querySelector('.plan').mark=1})
  write(main,'alpha','gamma')
  await run('echo next')
  await block('gamma')
  assert.equal(await p.evaluate(()=>document.querySelector('.plan').mark),1)

  // Collapsed stays collapsed in that project.
  await require('./settings.cjs')(p,'#gui');await run('cd ..');await p.waitForTimeout(700)
  assert.equal(await p.evaluate(()=>visible),false)
  await require('./settings.cjs')(p,'#gui');await block('gamma')

  // An extra tab stays on its project while the terminal moves.
  await choose(path.join(base,'none'))
  await p.click('[title="다른 프로젝트의 설계도 추가"]')
  await p.getByText('none 폴더에는 아직 설계도가 없습니다.').waitFor()
  assert.equal(await app.evaluate(()=>from),base) // next to the current project, where a worktree usually is
  await choose(tree)
  await p.getByRole('button',{name:'다른 프로젝트 폴더 선택',exact:true}).click()
  await block('beta')
  assert.deepEqual(await tabs(),['설계도본체','worktree'])

  // A new terminal starts where its neighbour is; each terminal brings its own project back.
  await p.click('.strip[data-active] .add')
  await p.waitForSelector('[data-tab="2"][data-status=idle]')
  assert.equal(await p.evaluate(()=>sessions.get(2).cwd),main)
  await run(`cd '${bare}'`)
  await until('the first tab to follow',async()=>(await tabs())[0]==='설계도bare')
  await block('beta')
  await p.locator('.strip:not([data-active]) .select').first().click()
  await p.getByText('아직 확정된 설계도가 없습니다.').waitFor()
  await p.locator('[data-tab="1"] .select').click()
  await block('gamma')
  await p.locator('.strip:not([data-active]) .end').nth(1).click()
  assert.deepEqual(await tabs(),['설계도본체'])

  // A folder without a 설계도 gets one from there, and opens as a project.
  await run(`cd '${fresh}'`);await choose(fresh)
  await p.click('#noPlan .make');await p.click('#finishProject')
  await until('the new project',()=>p.evaluate(dir=>space.dir===dir&&visible&&!document.querySelector('#noPlan'),fresh))
  assert.equal(await app.evaluate(()=>from),fresh)
  assert.ok(fs.existsSync(path.join(fresh,'.dev/pipeline.json')))
  await p.evaluate(()=>select(1))

  // Outside any project; and a network path reported by a program is never opened.
  await run('cd ~')
  await p.getByText('이 폴더에는 아직 설계도가 없습니다.').waitFor()
  assert.equal(await p.evaluate(()=>host.plan('\\\\127.0.0.1\\c$')),null)
  assert.equal(await p.evaluate(()=>host.plan('//127.0.0.1/c$')),null)

  // Choosing a folder on the first tab moves the terminal too, but only from an empty prompt.
  const odd=make("it's ‘여기’",'delta')
  await choose(odd)
  await p.getByRole('button',{name:'다른 프로젝트 폴더 선택',exact:true}).click()
  await block('delta')
  assert.equal(await p.evaluate(()=>sessions.get(1).cwd),odd)
  await until('the shell to settle',()=>p.evaluate(()=>!!goTo(sessions.get(1),'C:\\')))
  await choose(path.join(base,'none'));await p.click('.tab .folder')
  await p.getByText('none 폴더에는 아직 설계도가 없습니다.').waitFor()
  await p.locator('.strip:not([data-active]) .select').first().click();await block('delta')
  await p.evaluate(()=>sessions.get(1).term.focus());await p.keyboard.type('draft')
  await p.waitForTimeout(400)
  await choose(main);await p.click('.tab .folder');await block('gamma')
  assert.deepEqual(await tabs(),['설계도본체 · 터미널과 다른 폴더'])
  assert.deepEqual(await p.evaluate(()=>{const {cwd,term}=sessions.get(1),b=term.buffer.active;return [cwd,b.getLine(b.baseY+b.cursorY).translateToString(true).endsWith('>draft')||b.getLine(b.baseY+b.cursorY).translateToString(true).endsWith('> draft')]}),[odd,true])
  // Once the terminal moves by itself, the tab follows it again.
  await p.evaluate(()=>sessions.get(1).term.focus());await p.keyboard.press('Escape');await run(`cd '${bare}'`)
  await until('the tab to follow again',async()=>(await tabs())[0]==='설계도bare')

  // cmd and Git Bash started inside the terminal report their folder and take the folder choice too.
  const bash=path.join(process.env.ProgramFiles,'Git/bin/bash.exe')
  for(const [start,cd] of [['cmd',dir=>`cd /d "${dir}"`],[`& '${bash}'`,dir=>`cd '${dir}'`]]){
    await run(start)
    await until(start+' prompt',()=>p.evaluate(()=>sessions.get(1).nested&&sessions.get(1).status!=='running'))
    await run(cd(path.join(main,'src')));await block('gamma')
    assert.equal(await p.evaluate(()=>sessions.get(1).cwd),path.join(main,'src'))
    await until(start+' to settle',()=>p.evaluate(()=>!!goTo(sessions.get(1),'C:\\')))
    await choose(odd);await p.click('.tab .folder');await block('delta')
    assert.equal(await p.evaluate(()=>sessions.get(1).cwd),odd)
    await p.evaluate(()=>sessions.get(1).term.focus());await run('exit')
    await until('PowerShell again',()=>p.evaluate(()=>!sessions.get(1).nested))
    await until('PowerShell to settle',()=>p.evaluate(()=>!!goTo(sessions.get(1),'C:\\')))
  }

  // Every tab closes with the same button. The first one comes back with the 설계도 button.
  await choose(tree);await p.click('.addPlan');await block('beta')
  await p.locator('.strip:not([data-active]) .end').first().click()
  assert.deepEqual(await tabs(),['worktree'])
  await p.locator('.strip:not([data-active]) .end').first().click()
  assert.equal(await p.evaluate(()=>visible),false)
  await require('./settings.cjs')(p,'#gui');assert.equal((await tabs()).length,1)
  await p.evaluate(()=>sessions.get(1).term.focus())

  // A program started right after cd, before any prompt (Herdr Core only).
  if(process.env.NARANUI_BACKEND!=='native'){
    await run(`cd '${tree}'; ping -n 8 127.0.0.1`)
    await until('the folder of the running program',()=>p.evaluate(async dir=>await host.where(1)===dir,tree))
  }
  assert.deepEqual(errors,[])
  console.log('PASS cd following, project tabs, refresh, start folder')
}finally{await quit(app);await fs.promises.rm(base,{recursive:true,force:true,maxRetries:5,retryDelay:300})}
})().catch(e=>{console.error(e);process.exit(1)})
