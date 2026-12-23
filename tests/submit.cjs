// A menu that opens between paste and Enter must not receive the Enter.
const {_electron}=require('playwright-core')
const quit=require('./quit.cjs')
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const cwd=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'nara-menu-'))
;(async()=>{
  fs.writeFileSync(path.join(cwd,'mock.cs'),`
using System;
public class Mock {
  public static void Main(){
    Console.Write("> ");
    Console.ReadKey(true);
    Console.Clear();
    Console.WriteLine("Pick one");
    Console.WriteLine("1. Keep");
    Console.Write("Enter to select");
    bool picked=false;
    var end=DateTime.Now.AddSeconds(4);
    while(DateTime.Now<end){
      if(Console.KeyAvailable){ if(Console.ReadKey(true).Key==ConsoleKey.Enter)picked=true; }
      else System.Threading.Thread.Sleep(10);
    }
    Console.Clear();
    Console.WriteLine(picked ? "RESULT picked" : "RESULT safe");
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
    await p.waitForSelector('[data-tab="1"][data-status=idle]')
    await require('./settings.cjs')(p,'#workflow') // Test ordinary messages without an L2 greeting.
    await cmd('.\\claude.exe')
    await p.locator('[data-tab="1"] .name').getByText('Claude').waitFor()
    await p.click('.add')
    await p.waitForSelector('[data-tab="2"][data-status=idle]')
    await cmd('nara send n1 hello')
    await p.click('[data-tab="1"] .select')
    const result=p.locator('[data-session="1"]').getByText(/RESULT \w+/)
    await result.waitFor()
    assert.match(await result.textContent(),/RESULT safe/)
    assert.equal((await p.evaluate(()=>host.messages())).history[0].delivery,'draft')
    console.log('PASS menu during handoff cancels Enter')
  }finally{await quit(app)}
})().finally(()=>fs.rmSync(cwd,{recursive:true,maxRetries:8,retryDelay:200}))
