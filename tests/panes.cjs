// Pane menu, drag copy, paste, default widths and the direction of the diagram. The real clipboard is never touched.
const {_electron}=require('playwright-core')
const quit=require('./quit.cjs')
const assert=require('node:assert/strict')
const path=require('node:path')
;(async()=>{
const root=path.resolve(__dirname,'..')
const app=await _electron.launch({executablePath:require('electron'),args:[root,'--test-hidden','--project='+root],timeout:20000})
try{
  const p=await app.firstWindow()
  p.setDefaultTimeout(15000)
  const errors=[];p.on('pageerror',e=>errors.push(e.message))
  await app.evaluate(({clipboard})=>{
    globalThis.clip={text:'',writes:0}
    clipboard.writeText=async text=>{clip.text=text;clip.writes++}
    clipboard.readText=async()=>clip.text
  })
  const clip=text=>app.evaluate((_,text)=>{if(text!==undefined)clip.text=text;return {...clip}},text)
  const until=async(what,check)=>{for(const end=Date.now()+12000;!await check();await p.waitForTimeout(60))if(Date.now()>end)throw Error('timeout: '+what)}
  await p.waitForSelector('[data-tab="1"][data-status=idle]')

  // 2 : 1
  const widths=()=>p.evaluate(()=>[document.querySelector('[data-session="1"]').offsetWidth,document.querySelector('.plan:not([hidden])').offsetWidth])
  await p.waitForSelector('.plan:not([hidden])')
  const [term,plan]=await widths()
  assert(Math.abs(term/plan-2)<.03,`widths ${term}:${plan}`)

  // Only 2:1 and 1:2, across or down, in either order.
  const choose=value=>p.evaluate(v=>document.querySelector(`[data-mode="${v}"]`).click(),value)
  const areas=()=>p.evaluate(()=>[document.querySelector('[data-session="1"]'),document.querySelector('.plan:not([hidden])')].map(e=>({x:e.offsetLeft,y:e.offsetTop-34,w:e.offsetWidth,h:e.offsetHeight+34})))
  for(const axis of ['x','y'])for(const first of ['term','plan'])for(const big of ['term','plan']){
    for(const v of ['axis '+axis,'first '+first,'big '+big])await choose(v)
    const [t,g]=await areas(),dim=axis==='x'?'w':'h',other=axis==='x'?'h':'w',label=[axis,first,big].join()
    assert(Math.abs((big==='term'?t[dim]/g[dim]:g[dim]/t[dim])-2)<.03&&t[other]===g[other],label+JSON.stringify([t,g]))
    assert.equal(t[axis]<g[axis],first==='term',label)
    assert.equal(await p.locator('[data-mode][aria-pressed=true]').count(),3)
  }
  for(const v of ['axis x','first term','big term'])await choose(v)

  // Diagram: down in a tall pane, right in a wide one, for one path and for the comparison.
  const gui=p.frameLocator('.plan:not([hidden])')
  const click=locator=>locator.evaluate(el=>el.click()) // a mouse injected into a hidden window sometimes loses the click
  const flow=()=>gui.locator('.graph-node').evaluateAll(all=>{
    const r=all.map(n=>n.getBoundingClientRect())
    return {w:r[0].width,h:r[0].height,dx:r[1].left-r[0].left,dy:r[1].top-r[0].top,overlap:r.some((a,i)=>r.some((b,j)=>i<j&&a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom))}
  })
  await gui.locator('.graph-node').nth(1).waitFor()
  // In the comparison the second block may sit in another lane; it still comes after the first one.
  const down=lanes=>until('a diagram read downward',async()=>{const f=await flow();return f.dy>f.h&&(lanes||Math.abs(f.dx)<2)&&!f.overlap})
  const right=lanes=>until('a diagram read to the right',async()=>{const f=await flow();return f.dx>f.w&&(lanes||Math.abs(f.dy)<2)&&!f.overlap})
  await down()
  await click(gui.locator('.feature-card',{hasText:'에이전트 통신'}))
  await gui.locator('.graph-node',{hasText:'명령 전송'}).first().waitFor()
  await click(gui.locator('.filter-chip').first())
  await gui.locator('.filter-chip.active',{hasText:'전체 비교'}).waitFor({state:'attached'})
  await down(true)
  const paths=await gui.locator('.filter-chip').count()-1
  // Paths that share blocks are joined into one flow; the others keep a lane each.
  const merged=await gui.locator('.merged-route').count()
  await until('every path in the comparison',()=>gui.locator(merged?'.merge-fork .merge-branch':'.route').count().then(n=>merged?n>=paths&&n%paths===0:n===paths))
  if(merged)assert.equal(await gui.locator('.flow-terminal').count(),1)
  await choose('axis y')
  await right(true)
  await click(gui.locator('.filter-chip').nth(1))
  await gui.locator('.filter-chip.active',{hasText:'A2A'}).waitFor({state:'attached'})
  await right()
  await choose('axis x')
  await down()

  // Dragging over text copies it.
  await p.evaluate(()=>select(1))
  await p.keyboard.type('cls; echo ("copy"+"-me")');await p.keyboard.press('Enter')
  const row=()=>p.evaluate(()=>{const b=sessions.get(1).term.buffer.active;for(let i=0;i<b.length;i++)if(b.getLine(i).translateToString(true)==='copy-me')return i;return -1})
  await until('output',async()=>await row()>=0)
  const at=await row()
  const drag=to=>p.evaluate(({at,to})=>{
    const el=document.querySelector('[data-session="1"] .xterm-screen'),r=el.getBoundingClientRect(),t=sessions.get(1).term
    const w=r.width/t.cols,y=r.y+(at+.5)*r.height/t.rows
    const fire=(type,x,buttons,K=MouseEvent)=>el.dispatchEvent(new K(type,{bubbles:true,cancelable:true,clientX:r.x+x,clientY:y,button:0,buttons,detail:1,view:window}))
    fire('pointerdown',1,1,PointerEvent);fire('mousedown',1,1);if(to)fire('mousemove',w*to,1);fire('mouseup',to?w*to:1,0)
  },{at,to})
  await drag(0)
  await p.waitForTimeout(200)
  assert.equal((await clip()).writes,0,'a click copies nothing')
  await drag(7)
  await until('the copy',async()=>(await clip()).writes===1)
  assert.equal((await clip()).text,'copy-me')

  // Ctrl+V
  const text=()=>p.evaluate(()=>{const b=sessions.get(1).term.buffer.active;return Array.from({length:b.length},(_,i)=>b.getLine(i).translateToString(true)).join('\n')})
  await clip('echo 한글-붙여넣기')
  await p.keyboard.press('Control+v')
  await until('the paste',async()=>(await text()).includes('> echo 한글-붙여넣기'))
  await p.waitForTimeout(300)
  assert.equal((await text()).split('붙여넣기').length,2,'pasted once and not run')
  await p.keyboard.press('Escape')
  // Several lines at the prompt, or no text at all, are left to the program.
  await p.evaluate(()=>{window.inputs=[];const t=sessions.get(1).term;t.input=d=>inputs.push(d);const real=t.paste.bind(t);t.paste=d=>{inputs.push('paste');real(d)}})
  for(const value of ['one\ntwo','']){await clip(value);await p.keyboard.press('Control+v')}
  await until('both keys',()=>p.evaluate(()=>inputs.length===2))
  assert.deepEqual(await p.evaluate(()=>inputs),['\x16','\x16'])

  // Right click splits the pane under the mouse.
  const panes=()=>p.evaluate(()=>[...document.querySelectorAll('[data-session]')].filter(e=>!e.hidden).map(e=>{const r=e.getBoundingClientRect();return {id:Number(e.dataset.session),x:r.x,y:r.y}}))
  const menu=async(id,label)=>{
    const seen=await p.evaluate(id=>{
      let seen=0
      const el=document.querySelector(`[data-session="${id}"] .xterm-screen`),r=el.getBoundingClientRect(),o={bubbles:true,cancelable:true,clientX:r.x+30,clientY:r.y+30,button:2,view:window}
      el.addEventListener('mousedown',()=>seen++,{once:true})
      el.dispatchEvent(new MouseEvent('mousedown',o));el.dispatchEvent(new MouseEvent('contextmenu',o))
      return seen
    },id)
    assert.equal(seen,0,'the program does not get the right button')
    await p.getByRole('button',{name:label,exact:true}).click()
  }
  assert.equal((await panes()).length,1)
  await p.click('[data-tab="1"] .select')
  await menu(1,'오른쪽으로 나누기')
  let all=await panes(),a=all.find(x=>x.id===1),b=all.find(x=>x.id!==1)
  assert(all.length===2&&b.x>a.x+100&&b.y===a.y,JSON.stringify(all))
  await p.waitForSelector(`[data-tab="${b.id}"][data-status=idle]`)
  await menu(b.id,'아래로 나누기')
  all=await panes();const c=all.find(x=>x.id!==1&&x.id!==b.id);b=all.find(x=>x.id===b.id)
  assert(all.length===3&&c.y>b.y+100&&c.x===b.x&&b.x>a.x+100,JSON.stringify(all))
  // The chosen directions stay when the area changes its shape.
  await choose('axis y');await choose('big plan')
  all=await panes()
  const [ra,rb,rc]=[1,b.id,c.id].map(id=>all.find(x=>x.id===id))
  assert(rb.x>ra.x+100&&rc.y>rb.y&&rc.x===rb.x,JSON.stringify(all))
  await choose('axis x');await choose('big term')
  assert.equal(await p.evaluate(()=>focus),c.id)
  await menu(c.id,'이 터미널 닫기')
  await p.click('#confirmClose [value=close]')
  await until('the pane to close',async()=>(await panes()).length===2)
  // Tabs: into another pane, then out to a pane of its own.
  const move=(id,to,fx,fy)=>p.evaluate(({id,to,fx,fy})=>{
    const from=document.querySelector(`[data-tab="${id}"] .select`),a=from.getBoundingClientRect(),r=boxes.find(x=>x.g===find(to)),top=desk.offsetTop
    const fire=(el,type,x,y)=>el.dispatchEvent(new PointerEvent(type,{bubbles:true,clientX:x,clientY:y,button:0,buttons:1}))
    fire(from,'pointerdown',a.x+5,a.y+5)
    for(const x of [a.x+30,r.x+r.w*fx])fire(window,'pointermove',x,r.y+r.h*fy+top)
    const text=document.getElementById('feedback')?.textContent
    fire(window,'pointerup',r.x+r.w*fx,r.y+r.h*fy+top)
    return text
  },{id,to,fx,fy})
  assert.equal(await move(b.id,1,.5,.5),'탭으로 합치기')
  assert.deepEqual(await p.evaluate(()=>leaves(root).map(g=>g.ids.length)),[2])
  assert.equal(await move(b.id,1,.1,.5),'왼쪽')
  assert.deepEqual(await p.evaluate(()=>leaves(root).map(g=>g.ids[0])),[b.id,1])
  assert.equal(await move(b.id,1,.5,.5),'탭으로 합치기')
  assert.equal(await move(b.id,1,.5,.95),'아래')
  assert.deepEqual(await p.evaluate(()=>[root.axis,...leaves(root).map(g=>g.ids[0])]),['y',1,b.id])

  // Close every terminal of one pane, after one question; the other pane stays.
  await p.evaluate(id=>add(find(id)),b.id)
  const shown=await p.evaluate(id=>find(id).active,b.id)
  await menu(shown,'이 팬의 터미널 모두 닫기')
  assert.match(await p.textContent('#closeTitle'),/2개 모두/)
  await p.click('#confirmClose [value=cancel]')
  assert.equal(await p.evaluate(()=>sessions.size),3)
  await menu(shown,'이 팬의 터미널 모두 닫기')
  await p.click('#confirmClose [value=close]')
  await until('the whole pane to close',()=>p.evaluate(()=>sessions.size===1&&root.ids?.[0]===1&&focus===1))
  await p.evaluate(()=>{
    const full=[];while(sessions.size<12){full.push('x'+sessions.size);sessions.set(full.at(-1),{})}
    paneMenu(1,9999,9999)
    for(const id of full)sessions.delete(id)
  })
  assert.equal(await p.locator('[data-split]:disabled').count(),2)
  assert(await p.evaluate(()=>{const r=document.getElementById('paneMenu').getBoundingClientRect();return r.right<=innerWidth&&r.bottom<=innerHeight}))
  await p.keyboard.press('Escape')
  assert(await p.evaluate(()=>document.activeElement===sessions.get(1).term.textarea))
  assert.deepEqual(errors,[])
  console.log('PASS layout modes, diagram direction, drag copy, paste, pane menu, tab moves')
}finally{await quit(app)}
})()
