// Only an unfinished draft may hold a message back: not the mouse, not erased text.
const {_electron}=require('playwright-core')
const quit=require('./quit.cjs')
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const cwd=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'nara-type-'))
;(async()=>{
  fs.writeFileSync(path.join(cwd,'mock.cs'),`
using System;
public class Mock {
  public static void Main(){
    for(int n=0;;n++){
      Console.Clear();
      Console.WriteLine("handled "+n);
      Console.WriteLine("> ");
      Console.Write(new string('\\u2500',10));
      Console.SetCursorPosition(2,1);
      Console.ReadLine();
    }
  }
}`)
  require('node:child_process').execFileSync('powershell.exe',['-NoProfile','-Command',
    'Add-Type -Path mock.cs -OutputAssembly claude.exe -OutputType ConsoleApplication'],{cwd,windowsHide:true})
  const run=async(name,test)=>{
    const early=test.early
    const app=await _electron.launch({executablePath:require('electron'),args:[path.resolve(__dirname,'..'),'--test-hidden','--project='+cwd]})
    try{
      const p=await app.firstWindow()
      p.setDefaultTimeout(12000)
      const cmd=async text=>{await p.keyboard.type(text);await p.keyboard.press('Enter')}
      const show=id=>p.click('[data-tab="'+id+'"] .select')
      const history=()=>p.evaluate(()=>host.messages().then(d=>d.history))
      const delivery=async()=>(await history())[0]?.delivery
      // waitForFunction does not await promises, so poll from here.
      const until=async check=>{
        for(const end=Date.now()+12000;!await check();await new Promise(r=>setTimeout(r,15)))
          if(Date.now()>end)throw Error('timeout: '+check)
      }
      await p.waitForSelector('[data-tab="1"][data-status=idle]')
      if(early)await app.evaluate((_,root)=>{
        const {Broker}=process.getBuiltinModule('module').createRequire(root+'/workspace/main.cjs')('./bridge/broker.cjs')
        const identify=Broker.prototype.identify
        globalThis.hold=true
        Broker.prototype.identify=function(){return hold?undefined:identify.call(this)}
      },path.resolve(__dirname,'..'))
      await require('./settings.cjs')(p,'#workflow') // Test ordinary messages without an L2 greeting.
      await cmd('.\\claude.exe')
      if(early){
        await p.locator('[data-session="1"]').getByText('handled 0').waitFor()
        await p.keyboard.type('a')
        await p.locator('[data-session="1"]').getByText('> a').waitFor()
        await p.keyboard.press('Home')
        assert(!await p.evaluate(()=>sessions.get(1).auto),'letter must precede identification')
        await app.evaluate(()=>{hold=false})
        await p.locator('[data-tab="1"] .name').getByText('Claude').waitFor()
        await p.waitForTimeout(2500)
        assert(!await p.evaluate(()=>sessions.get(1).ready),'a letter typed at startup is a draft, wherever the cursor is')
        await p.keyboard.press('End');await p.keyboard.press('Backspace')
        await until(()=>p.evaluate(()=>sessions.get(1).ready))
        return console.log('PASS '+name)
      }
      await p.locator('[data-tab="1"] .name').getByText('Claude').waitFor()
      await p.waitForFunction(()=>sessions.get(1).ready)
      await p.click('.add')
      await p.waitForSelector('[data-tab="2"][data-status=idle]')
      const send=async()=>{await show(2);await cmd('nara send n1 hello');await until(async()=>(await history()).length)}
      await show(1)
      await test({p,send,show,delivery,until})
      if(await test.after?.(p))return console.log('PASS '+name)
      await until(async()=>await delivery()==='submitted')
      await p.waitForFunction(()=>{
        const b=sessions.get(1).term.buffer.active
        return b.getLine(b.baseY)?.translateToString(true).trimEnd()==='handled 1'
      })
      console.log('PASS '+name)
    }finally{await quit(app)}
  }
  const results=await Promise.allSettled([
    run('mouse over the terminal',async({p,send})=>{
      // Claude Code turns on mouse tracking, so moving over it sends data.
      await p.evaluate(()=>new Promise(done=>sessions.get(1).term.write('\x1b[?1003h\x1b[?1006h',done)))
      const r=await p.locator('[data-session="1"]').boundingBox()
      await p.mouse.move(r.x+60,r.y+60);await p.mouse.move(r.x+160,r.y+120,{steps:5})
      await p.mouse.down();await p.mouse.up();await p.mouse.wheel(0,-120)
      await p.waitForTimeout(500)
      await p.keyboard.press('End')
      await send()
      await p.locator('[data-session="2"]').getByText(/submitted/).first().waitFor()
    }),
    run('draft held until erased',async({p,send,show,delivery})=>{
      await p.keyboard.type('a')
      await send();await p.waitForTimeout(2500)
      assert.equal(await delivery(),undefined,'one-letter draft must hold the message')
      await show(1)
      await p.keyboard.type('b');await p.keyboard.press('Backspace');await p.waitForTimeout(1500)
      assert.equal(await delivery(),undefined,'remaining letter must hold the message')
      await p.keyboard.press('Backspace')
    }),
    run('click between paste and Enter',Object.assign(async({p,send})=>{
      await p.evaluate(()=>{
        const timer=setInterval(async()=>{
          if((await host.messages()).history[0]?.delivery!=='draft')return
          clearInterval(timer)
          sessions.get(1).term.input('\x1b[<0;5;5M')
          window.clicked=true
        },15)
      })
      await send()
    },{after:async p=>{
      await p.waitForFunction(()=>window.clicked)
      await p.waitForTimeout(1500)
      assert.equal(await p.evaluate(()=>host.messages().then(d=>d.history[0].delivery)),'draft','click must cancel the pending Enter')
      return true
    }})),
    run('letter typed before identification',{early:true}),
    run('real Shift+F3 before Enter',Object.assign(async({p,show,until,delivery})=>{
      // Shift+F3 has the same bytes as a cursor position reply.
      await show(2)
      await p.keyboard.type('Start-Sleep 2; nara send n1 hello');await p.keyboard.press('Enter')
      await show(1)
      await until(async()=>await delivery()==='draft')
      await p.keyboard.press('Shift+F3')
    },{after:async p=>{
      await p.waitForTimeout(1500)
      assert.equal(await p.evaluate(()=>host.messages().then(d=>d.history[0].delivery)),'draft','a real key must cancel the pending Enter')
      return true
    }})),
    run('keys and terminal reports',Object.assign(async()=>{},{after:async p=>{
      const dirty=list=>p.evaluate(list=>list.map(text=>{
        const s=sessions.get(1)
        s.dirty=false;s.term.input(text)
        return [JSON.stringify(text),s.dirty]
      }),list)
      const E='\x1b'
      for(const [key,edit] of await dirty(['a',E+'P',E+']',E+'[A',E+'[3~',E+'[97u',E+'\r',E+'[200~a\rb'+E+'[201~']))
        assert.equal(edit,true,key+' is an edit')
      for(const [key,edit] of await dirty([E+'[I',E+'[<35;9;9M',E+'[<0;9;9M',E+'[<0;9;9m',E+'[<64;9;9M',E+'[12;3R',E+'[?1;2c',
        E+'[?2026;2$y',E+'[?0u',E+']11;rgb:0/0/0'+E+'\\',E+'P1$r0m'+E+'\\']))
        assert.equal(edit,false,key+' is not an edit')
      // Home and End preserve the edit flag. Neither may turn a draft into a blank.
      for(const flag of [false,true]){
        assert.equal(await p.evaluate(flag=>{
          const s=sessions.get(1)
          s.dirty=flag
          s.term.input('\x1b[H')
          s.term.input('\x1b[F')
          return s.dirty
        },flag),flag)
      }
      // A dirty prompt is empty only above a real border: drawn from column 0, nothing but line.
      const line='\u2500'.repeat(10)
      await p.waitForTimeout(1500) // let the echo of the keys above finish
      for(const [below,ready] of [[line,true],['  \u2500\u2500\u2500 memo',false],['  '+line,false],[line+' memo',false],['',false],[line,true]]){
        const got=await p.evaluate(async below=>{
          const s=sessions.get(1)
          clearTimeout(s.settle);s.settle=null
          s.dirty=true;s.ready=false
          await new Promise(done=>s.term.write('\x1b[2J\x1b[H> \r\n'+below+'\r\n  body\x1b[1;3H',done))
          await new Promise(r=>setTimeout(r,900))
          return s.ready
        },below)
        assert.equal(got,ready,JSON.stringify(below)+' below the prompt')
      }
      // Codex draws no border. Its dim placeholder shows that the input is empty; blank rows alone do not.
      const hint='\u203a \x1b[2mAsk Codex to do anything\x1b[22m'
      for(const [auto,prompt,ready] of [['Codex',hint,true],['Codex','\u203a ',false],['Codex','\u203a typed',false],['Claude',hint,false]]){
        const got=await p.evaluate(async([auto,prompt])=>{
          const s=sessions.get(1),was=s.auto
          clearTimeout(s.settle);s.settle=null
          s.auto=auto;s.dirty=true;s.ready=false
          await new Promise(done=>s.term.write('\x1b[2J\x1b[H'+prompt+'\r\n\r\n  model\x1b[1;3H',done))
          await new Promise(r=>setTimeout(r,900))
          s.auto=was
          return s.ready
        },[auto,prompt])
        assert.equal(got,ready,auto+' '+JSON.stringify(prompt))
      }
      const placeholder=await p.evaluate(async()=>{
        const s=sessions.get(1)
        s.dirty=false
        const esc='\x1b'
        await new Promise(done=>s.term.write(esc+'[2J'+esc+'[H──────\r\n❯\u00a0Try "test"\r\n──────'+esc+'[2;3H',done))
        const b=s.term.buffer.active
        return [blankPrompt(b,s),blankPrompt(b,{auto:'Claude',dirty:true}),blankPrompt(b,{auto:'Other'})]
      })
      assert.deepEqual(placeholder,[true,false,false])
      return true
    }}))
  ])
  const failed=results.filter(r=>r.status==='rejected')
  for(const f of failed)console.error(f.reason)
  if(failed.length)process.exitCode=1
})().finally(()=>fs.rmSync(cwd,{recursive:true,maxRetries:8,retryDelay:200}))
