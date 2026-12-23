const {_electron}=require('playwright-core')
const quit=require('./quit.cjs')
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const cwd=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'nara-cli-'))
;(async()=>{
  fs.writeFileSync(path.join(cwd,'mock.cs'),`
using System;
public class Mock {
  public static void Main(){
    Console.WriteLine("Do you want to allow access?");
    Console.ReadLine();
    Console.Clear();
    Console.Write("> ");
    string msg=Console.ReadLine();
    Console.WriteLine("esc to interrupt");
    System.Threading.Thread.Sleep(1800);
    Console.Clear();
    Console.WriteLine(msg.Contains("hello") ? "received" : "bad");
    Console.Write("> ");
    Console.ReadLine();
  }
}`)
  require('node:child_process').execFileSync('powershell.exe',['-NoProfile','-Command',
    'Add-Type -Path mock.cs -OutputAssembly claude.exe -OutputType ConsoleApplication'],{cwd,windowsHide:true})
  const app=await _electron.launch({executablePath:require('electron'),args:[path.resolve(__dirname,'..'),'--test-hidden','--project='+cwd]})
  try{
    const p=await app.firstWindow()
    p.setDefaultTimeout(15000)
    const cmd=async text=>{await p.keyboard.type(text);await p.keyboard.press('Enter')}
    const state=async v=>{await p.waitForSelector('[data-tab="1"][data-status='+v+']');console.log(v)}
    await state('idle')
    await require('./settings.cjs')(p,'#workflow') // Test ordinary messages without an L2 greeting.
    await cmd('.\\claude.exe')
    await state('needs')
    assert.equal(await p.textContent('[data-tab="1"] .name'),'Claude')
    assert.equal(await p.textContent('[data-tab="1"] .addr'),'n1')
    await p.click('.add')
    await p.waitForSelector('[data-tab="2"][data-status=idle]')
    await cmd('nara send n1 hello')
    await p.waitForSelector('[data-tab="1"][data-unread]')
    await state('needs')
    await p.locator('[data-session="2"]').getByText(/queued/).first().waitFor()
    await p.click('[data-tab="1"] .select')
    await cmd('yes')
    await state('running')
    await p.locator('[data-session="1"]').getByText('received',{exact:true}).waitFor()
    await state('done')
    const data=await p.evaluate(()=>host.messages())
    assert.equal(data.history[0].delivery,'submitted')
    await p.click('[data-tab="2"] .select')
    await cmd('nara receipt 1')
    await p.locator('[data-session="2"]').getByText(/submitted/).first().waitFor()
    console.log('PASS queued during approval, PTY delivery, completion')
  }finally{await quit(app)}
})().finally(()=>fs.rmSync(cwd,{recursive:true,maxRetries:8,retryDelay:200}))
