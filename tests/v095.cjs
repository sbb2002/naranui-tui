// v0.9.5 hotfix verification:
// 1) No auto-greeting / quiet L1-L4 switches + manual sendGuide
// 2) Gemini/agy Enter retry verification + false-positive immunity during paste
// 3) L4 40% auto-compact (including late built-in auto-compact override), quota expiry, stale queue TTL, nara cancel
// 4) A2A turn limit enforcement, reply exemption, UI extend/reset, human-submit auto-reset
// 5) Blueprint canvas wheel pan (portrait vertical / landscape horizontal), Ctrl+wheel cursor zoom, grid sync, pan bounds
const {_electron}=require('playwright-core')
const quit=require('./quit.cjs')
const assert=require('node:assert/strict')
const {once}=require('node:events')
const {execFileSync,spawn}=require('node:child_process')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {Broker}=require('../workspace/bridge/broker.cjs')
const compact=require('../workspace/bridge/compact.cjs')
const request=require('../workspace/bridge/client.cjs')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))

// Part 1: Unit tests for compact policy, stale expiry, quota expiry, cancel, turn limits.
async function unitTests(){
  // Compact decisions: L4 triggers at 40% even when built-in auto-compact defaults to 85-90%.
  const claudeInfo={supported:true,command:'/compact',builtin:true,builtinThreshold:85}
  const lowBuiltin={supported:true,command:'/compact',builtin:true,builtinThreshold:35}
  assert.equal(compact.shouldAutoCompact({mode:true,level:'L2',auto:'Claude',compactInfo:claudeInfo,contextPct:45,turnCount:2,lastCompactTurn:-1}).run,false)
  assert.equal(compact.shouldAutoCompact({mode:true,level:'L4',auto:'Claude',compactInfo:claudeInfo,contextPct:39,turnCount:2,lastCompactTurn:-1}).run,false)
  assert.equal(compact.shouldAutoCompact({mode:true,level:'L4',auto:'Claude',compactInfo:claudeInfo,contextPct:40,turnCount:2,lastCompactTurn:-1}).run,true)
  assert.equal(compact.shouldAutoCompact({mode:true,level:'L4',auto:'Claude',compactInfo:lowBuiltin,contextPct:45,turnCount:2,lastCompactTurn:-1}).run,false)
  assert.equal(compact.shouldAutoCompact({mode:true,level:'L4',auto:'Claude',compactInfo:claudeInfo,contextPct:55,compacting:true,turnCount:2,lastCompactTurn:-1}).run,false)
  assert.equal(compact.shouldAutoCompact({mode:true,level:'L4',auto:'Antigravity',compactInfo:claudeInfo,contextPct:10,needsRecoveryCompact:true}).run,true)
  assert.equal(compact.shouldAutoCompact({mode:true,level:'L4',auto:'Claude',compactInfo:claudeInfo,contextPct:55,turnCount:2,lastCompactTurn:2}).run,false)

  // Broker turn limits, reply bypass, cancel, stale expiry, quota expiry.
  const broker=new Broker(()=>{},true,{turnLimit:2,turnAutoReset:true,staleMs:120})
  clearInterval(broker.timer)
  try{
    await once(broker.server,'listening')
    const a=broker.register(1),b=broker.register(2)
    Object.assign(process.env,a)
    const r1=await request('send',['n2','first task'])
    assert.equal(r1.turns.used,1)
    assert.equal(r1.turns.remaining,1)
    const r2=await request('send',['n2','second task'])
    assert.equal(r2.turns.used,2)
    assert.equal(r2.turns.remaining,0)
    // 3rd send must be blocked by turn limit.
    await assert.rejects(request('send',['n2','third task']),/A2A 턴 제한/)
    // Reply from n2 is ALWAYS allowed even at turn limit.
    Object.assign(process.env,b)
    const rep=await request('reply',['n1','done with tasks'])
    assert.equal(rep.delivery,'queued')
    // Extend +3 allows more sends.
    broker.extendTurns(3)
    Object.assign(process.env,a)
    const r3=await request('send',['n2','extended task'])
    assert.equal(r3.turns.used,3)
    assert.equal(r3.turns.effective,5)
    // Cancel pending message via nara cancel.
    const c=await request('cancel',[String(r3.seq)])
    assert.equal(c.cancelled,1)
    assert.equal((await request('receipt',[String(r3.seq)])).delivery,'cancelled')
    // Human submit auto-resets turns.
    broker.noteHumanSubmit()
    assert.equal(broker.turnState().used,0)
    // Stale message TTL expiry.
    const r4=await request('send',['n2','will expire'])
    await sleep(180)
    assert.equal((await request('receipt',[String(r4.seq)])).delivery,'expired')
    // Quota error immediately expires queued messages and marks recovery compact.
    broker.staleMs=600000
    const p2=broker.peers.get('n2')
    p2.used=true
    const r5=await request('send',['n2','queued before quota'])
    broker.noteQuotaError(p2)
    assert.equal((await request('receipt',[String(r5.seq)])).delivery,'expired')
    assert.equal((await request('receipt',[String(r5.seq)])).reason,'quota_exhausted')
    assert.equal(p2.needsRecoveryCompact,true)
    console.log('PASS v0.9.5 unit tests (compact policy, turn limit, reply bypass, cancel, stale & quota expiry)')
  }finally{broker.close()}
}

// Part 2: Electron E2E tests for Gemini/agy Enter retry, L4 40% auto-compact, UI turn limit, and blueprint interactions.
async function electronTests(){
  const tmp=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'nara-v095-')))
  // Mock agy.exe that:
  // - Shows idle prompt with border and status footer
  // - Mode 'retry': ignores the 1st Enter after paste (keeping pasted text on screen), accepts the 2nd Enter!
  // - Mode 'compact': displays '55% context left' (= 45% used) and slash popup on /compact, executes on Enter!
  fs.writeFileSync(path.join(tmp,'agy_mock.cs'),`
using System;
using System.Text;
public class AgyMock {
  public static void Main(string[] args){
    string mode=args.Length>0?args[0]:"retry";
    Console.InputEncoding=Encoding.UTF8;
    Console.OutputEncoding=Encoding.UTF8;
    string buf="";
    int entersIgnored=0;
    Action draw=()=>{
      Console.Write("\\x1b[2J\\x1b[H");
      Console.WriteLine(new string('\\u2500',50));
      Console.WriteLine("> "+buf);
      Console.WriteLine(new string('\\u2500',50));
      if(buf.StartsWith("/")){
        Console.WriteLine("↑/↓ Navigate · enter Select · tab Complete");
        Console.WriteLine("esc to cancel   auto · Gemini Neon");
      }else if(mode=="compact"){
        Console.WriteLine("? for shortcuts   55% context left   auto · Gemini Neon");
      }else{
        Console.WriteLine("? for shortcuts   auto · Gemini Neon");
      }
      int w=Math.Max(1,Console.WindowWidth);
      int total=2+buf.Length;
      int curRow=2+(total/w);
      int curCol=1+(total%w);
      Console.Write("\\x1b["+curRow+";"+curCol+"H");
    };
    draw();
    while(true){
      var k=Console.ReadKey(true);
      if(k.Key==ConsoleKey.Enter){
        if(mode=="retry" && buf.Contains("<nara") && entersIgnored==0){
          entersIgnored++;
          // Simulate agy swallowing the 1st Enter: pasted text remains sitting in the prompt!
          draw();
          continue;
        }
        string submitted=buf;
        buf="";
        Console.Write("\\x1b[2J\\x1b[H");
        Console.WriteLine("ACCEPTED_RETRIES:"+entersIgnored);
        Console.WriteLine("ACCEPTED_CMD:"+(submitted.Length>40?submitted.Substring(0,40):submitted));
        Console.WriteLine("HAS_CANCEL:"+(submitted.Contains("check esc to cancel")?"YES":"NO"));
        Console.WriteLine(new string('\\u2500',50));
        Console.WriteLine("> ");
        Console.WriteLine(new string('\\u2500',50));
        Console.WriteLine("? for shortcuts   85% context left   auto · Gemini Neon");
        Console.Write("\\x1b[5;3H");
        continue;
      }
      if(k.KeyChar=='\\x1b') continue;
      if(k.KeyChar!=0){
        buf+=k.KeyChar;
        // Strip bracketed paste markers if ConPTY passed them through raw
        if(buf.EndsWith("[200~")) buf=buf.Substring(0,buf.Length-5);
        else if(buf.EndsWith("[201~")){ buf=buf.Substring(0,buf.Length-5); draw(); }
        else if(!Console.KeyAvailable) draw();
      }
    }
  }
}`)
  execFileSync('powershell.exe',['-NoProfile','-Command',
    'Add-Type -Path agy_mock.cs -OutputAssembly agy.exe -OutputType ConsoleApplication'],{cwd:tmp,windowsHide:true})

  // Create a multi-node blueprint in tmp for wheel / Ctrl+wheel / grid / bounds testing.
  fs.mkdirSync(path.join(tmp,'.dev'))
  const steps=Array.from({length:12},(_,i)=>'s'+i)
  fs.writeFileSync(path.join(tmp,'.dev','pipeline.json'),JSON.stringify({
    name:'v095-map',
    goal:'Verify canvas wheel, zoom, grid and bounds',
    features:[{id:'F1',name:'긴 경로',paths:[{label:'기본',steps}]}],
    nodes:Object.fromEntries(steps.map((id,i)=>[id,{id,name:'단계 '+i,note:'테스트 블록 '+i,status:i<4?'done':'planned'}]))
  }))

  const app=await _electron.launch({
    executablePath:require('electron'),
    args:[path.resolve(__dirname,'..'),'--test-hidden','--project='+tmp],
    timeout:20000
  })
  try{
    const p=await app.firstWindow()
    p.setDefaultTimeout(15000)
    const errors=[];p.on('pageerror',e=>errors.push(e.message))
    const until=async(what,fn,ms=12000)=>{for(const end=Date.now()+ms;!await fn();await sleep(60))if(Date.now()>end)throw Error('timeout: '+what)}
    const cmd=async text=>{await p.keyboard.type(text);await p.keyboard.press('Enter')}
    await p.waitForSelector('[data-tab="1"][data-status=idle]')

    // --- Test A: Blueprint wheel pan, Ctrl+wheel cursor zoom, grid sync, bounds clamping ---
    const gui=p.frameLocator('.plan:not([hidden])')
    await gui.locator('.graph-node').first().waitFor()
    const readCanvas=()=>gui.locator('#canvasWrap').evaluate(wrap=>{
      const cs=getComputedStyle(wrap)
      return {
        panX:viewState.panX,panY:viewState.panY,zoom:viewState.zoom,
        gridX:wrap.style.getPropertyValue('--grid-x'),gridY:wrap.style.getPropertyValue('--grid-y'),
        gridMinor:wrap.style.getPropertyValue('--grid-minor'),
        bounds:panBounds(),
        portrait:matchMedia('(orientation: portrait)').matches
      }
    })
    // Set zoom to 1.0 so diagram overflows horizontally in landscape and vertically in portrait.
    await p.evaluate(()=>document.querySelector('[data-mode="axis y first term"]').click()) // landscape wide blueprint
    await until('landscape blueprint',async()=>!(await readCanvas()).portrait)
    await gui.locator('#canvasWrap').evaluate(()=>{setCanvasZoom(1.2)})
    const beforeL=await readCanvas()
    // Plain wheel down in landscape -> moves left/right (panX changes, panY stays).
    await gui.locator('#canvasWrap').evaluate(wrap=>{
      wrap.dispatchEvent(new WheelEvent('wheel',{deltaY:120,bubbles:true,cancelable:true}))
    })
    const afterWheelL=await readCanvas()
    assert(afterWheelL.panX!==beforeL.panX,'landscape wheel must pan horizontally')
    assert.equal(afterWheelL.gridX,Math.round(afterWheelL.panX)+'px','grid X must track panX')

    // Ctrl+wheel zoom anchors cursor and updates grid scale.
    await gui.locator('#canvasWrap').evaluate(wrap=>{
      const r=wrap.getBoundingClientRect()
      wrap.dispatchEvent(new WheelEvent('wheel',{deltaY:-120,ctrlKey:true,clientX:r.left+r.width*0.4,clientY:r.top+r.height*0.5,bubbles:true,cancelable:true}))
    })
    const afterZoom=await readCanvas()
    assert(afterZoom.zoom>afterWheelL.zoom,'Ctrl+wheel up must zoom in')
    assert(parseFloat(afterZoom.gridMinor)>parseFloat(afterWheelL.gridMinor),'grid size must scale with zoom')

    // Extreme drag must be clamped strictly within panBounds (never infinite void).
    await gui.locator('#canvasWrap').evaluate(wrap=>{
      const r=wrap.getBoundingClientRect()
      wrap.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,buttons:1,pointerId:1,clientX:r.left+50,clientY:r.top+50}))
      wrap.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,button:0,buttons:1,pointerId:1,clientX:r.left+9000,clientY:r.top+9000}))
      wrap.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:0,buttons:0,pointerId:1,clientX:r.left+9000,clientY:r.top+9000}))
    })
    const afterClampMax=await readCanvas()
    assert(afterClampMax.panX<=afterClampMax.bounds.maxX+0.5&&afterClampMax.panX>=afterClampMax.bounds.minX-0.5,'panX clamped at max')
    assert(afterClampMax.panY<=afterClampMax.bounds.maxY+0.5&&afterClampMax.panY>=afterClampMax.bounds.minY-0.5,'panY clamped at max')

    // Portrait mode: plain wheel down pans vertically (panY changes).
    await p.evaluate(()=>document.querySelector('[data-mode="axis x first term"]').click())
    await until('portrait blueprint',async()=>(await readCanvas()).portrait)
    await gui.locator('#canvasWrap').evaluate(()=>{setCanvasZoom(1.2)})
    const beforeP=await readCanvas()
    await gui.locator('#canvasWrap').evaluate(wrap=>{
      wrap.dispatchEvent(new WheelEvent('wheel',{deltaY:120,bubbles:true,cancelable:true}))
    })
    const afterWheelP=await readCanvas()
    assert(afterWheelP.panY!==beforeP.panY,'portrait wheel must pan vertically')
    assert.equal(afterWheelP.gridY,Math.round(afterWheelP.panY)+'px','grid Y must track panY')
    console.log('PASS blueprint wheel (portrait/landscape), Ctrl+wheel zoom, grid sync, pan bounds')

    // --- Test B: Gemini/agy Enter retry + false-positive immunity (esc to cancel inside payload) ---
    await p.evaluate(()=>select(1))
    await cmd('.\\agy.exe retry')
    await p.waitForFunction(()=>sessions.get(1).auto==='Antigravity'&&sessions.get(1).ready)
    await p.click('.add')
    await p.waitForSelector('[data-tab="2"][data-status=idle]')
    // Configure turn limit = 1 via UI to also test UI turn-limit controls!
    await p.evaluate(()=>{document.querySelector('header details').open=true})
    await p.fill('#turnLimit','1')
    await p.locator('#turnLimit').dispatchEvent('change')
    await p.evaluate(()=>{document.querySelector('header details').open=false})
    await p.evaluate(()=>select(2))
    await cmd('nara send n1 "check esc to cancel handling"')
    await p.locator('[data-session="2"]').getByText(/"delivery":"submitted"/).first().waitFor()
    await p.click('[data-tab="1"] .select')
    await p.locator('[data-session="1"]').getByText('ACCEPTED_RETRIES:1').first().waitFor()
    await p.locator('[data-session="1"]').getByText('HAS_CANCEL:YES').first().waitFor()
    console.log('PASS Gemini/agy Enter retry after swallowed 1st Enter + false-positive immunity')

    // Verify 2nd send is blocked by turn limit = 1, then +3 extend unblocks it!
    await p.click('[data-tab="2"] .select')
    await cmd('nara send n1 "over limit"')
    await p.locator('[data-session="2"]').getByText(/A2A 턴 제한/).first().waitFor()
    assert.equal(await p.locator('#mail').getAttribute('data-limit'),'')
    await require('./settings.cjs')(p,'#turnExtend')
    await p.evaluate(()=>select(2))
    await cmd('nara send n1 "after extend"')
    await p.locator('[data-session="2"]').getByText(/"delivery":"submitted"/).nth(1).waitFor()
    console.log('PASS A2A turn limit UI enforcement and +3 extend')

    // --- Test C: L4 40% auto-compact on agy (55% context left = 45% used) ---
    await p.click('.add')
    await p.waitForSelector('[data-tab="3"][data-status=idle]')
    await cmd('.\\agy.exe compact')
    await p.waitForFunction(()=>sessions.get(3).auto==='Antigravity'&&sessions.get(3).ready&&sessions.get(3).contextPct===45)
    // In L2: must NOT auto-compact.
    await sleep(900)
    const beforeL4=await p.evaluate(()=>{
      const b=sessions.get(3).term.buffer.active
      return Array.from({length:b.length},(_,i)=>b.getLine(i)?.translateToString(true)||'').join('\n')
    })
    assert(!beforeL4.includes('ACCEPTED_CMD:/compact'),'L2 must not auto-compact')
    // Switch tab 3 to L4 -> must auto-send /compact and succeed despite slash popup!
    await p.evaluate(()=>{host.shell('level',3,'L4')})
    await p.locator('[data-session="3"]').getByText('ACCEPTED_CMD:/compact').first().waitFor()
    console.log('PASS L4 40% auto-compact on agy (with slash popup)')

    assert.deepEqual(errors,[])
  }finally{
    await quit(app)
    fs.rmSync(tmp,{recursive:true,force:true,maxRetries:8,retryDelay:200})
  }
}

;(async()=>{
  await unitTests()
  await electronTests()
  console.log('PASS ALL v0.9.5 hotfix tests')
})().catch(e=>{console.error(e);process.exit(1)})
