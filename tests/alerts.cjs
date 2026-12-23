const {_electron}=require('playwright-core')
const quit=require('./quit.cjs')
const assert=require('node:assert/strict')
const path=require('node:path')
;(async()=>{
  const app=await _electron.launch({executablePath:require('electron'),args:[path.resolve(__dirname,'..'),'--test-hidden','--project='+__dirname],timeout:20000})
  try{
    const p=await app.firstWindow()
    p.setDefaultTimeout(15000)
    await app.evaluate(({Notification,BrowserWindow})=>{
      globalThis.notes=[]
      // The click below would bring the hidden window up and take the user's keyboard.
      const [w]=BrowserWindow.getAllWindows();w.show=w.focus=()=>{globalThis.raised=true}
      Notification.prototype.show=function(){notes.push(this)}
    })
    const notes=()=>app.evaluate(()=>notes.map(n=>({title:n.title,body:n.body})))
    const focus=v=>p.evaluate(v=>{document.hasFocus=()=>v},v)
    const cmd=async text=>{await p.keyboard.type(text);await p.keyboard.press('Enter')}
    const status=(id,v)=>p.waitForSelector('[data-tab="'+id+'"][data-status='+v+']')
    const auto=async()=>{
      await cmd('nara status auto')
      // Typing ahead of the prompt would hide the next command from status detection.
      await p.waitForFunction(()=>{
        const tab=document.querySelector('[data-tab="1"]')
        return !tab.querySelector('.select').title.includes('직접 설정')&&['idle','done'].includes(tab.dataset.status)
      })
    }
    const settle=()=>p.waitForTimeout(1600)
    await focus(true)
    await status(1,'idle')
    // Seen tab: silent.
    await p.click('[data-session="1"]')
    await cmd('nara status needs');await status(1,'needs');await settle()
    assert.equal((await notes()).length,0)
    await auto()
    // Window without focus: one alert, redraws do not repeat it.
    await focus(false)
    await cmd('nara status error');await status(1,'error');await settle()
    await require('./settings.cjs')(p,'#gui');await require('./settings.cjs')(p,'#gui');await settle()
    let list=await notes()
    assert.equal(list.length,1)
    assert.match(list[0].title,/ · 오류$/);assert.equal(list[0].body,'tests · n1')
    // Shorter than a second, and Done: silent.
    await p.click('[data-session="1"]')
    await cmd('nara status needs; nara status running');await status(1,'running');await settle()
    await cmd('nara status done');await status(1,'done');await settle()
    assert.equal((await notes()).length,1)
    await auto()
    // A hidden tab is silent while the app is in use. In the background it alerts, and a click reveals it.
    await focus(true)
    await cmd('Start-Sleep 4; Read-Host "Continue [y/n]"')
    await p.click('.add')
    await status(2,'idle');await status(1,'needs');await settle()
    assert.equal((await notes()).length,1)
    await p.evaluate(()=>{for(const s of sessions.values())s.watched=''})
    await focus(false);await p.evaluate(()=>paintStatus(1));await settle()
    list=await notes()
    assert.equal(list.length,2);assert.match(list[1].title,/ · 확인 필요$/)
    assert(!await p.isVisible('[data-session="1"]'))
    await app.evaluate(()=>{notes[1].emit('click')})
    await p.waitForSelector('[data-session="1"]:visible')
    assert(await app.evaluate(()=>globalThis.raised))
    // A manual label must not hide a shell that dies while already in error.
    await cmd('y');await status(1,'done')
    await cmd('nara status idle');await p.waitForFunction(()=>document.querySelector('[data-tab="1"] .select').title.includes('직접 설정'))
    await settle()
    await focus(false)
    await cmd('Write-Output "Login required"; Start-Sleep 3; exit 1')
    await p.locator('[data-session="1"]').getByText('[세션 종료]').waitFor()
    await status(1,'error');await settle()
    assert.equal((await notes()).length,3)
    // Closing the tab drops its alert.
    await app.evaluate(()=>{notes[2].close=()=>{globalThis.dropped=true}})
    await p.click('[data-tab="1"] .end')
    await p.locator('[data-tab="1"]').waitFor({state:'detached'})
    assert(await app.evaluate(()=>globalThis.dropped))
    console.log('PASS alerts')
  }finally{await quit(app)}
})()
