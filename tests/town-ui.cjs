// The town: every picture exists, agents stand at their blocks, their moves follow state and tool, letters fly, a click opens the terminal.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
const root='C:\\work\\demo'
const node=(id,status)=>({id,name:id,status,purpose:'p',files:[id+'.js']})
const pipeline={schema_version:1,project:{name:'demo',objective:'o'},features:[{id:'f',name:'F',paths:[{id:'p',label:'P',steps:['a','b','c','d','e']}]}],
  nodes:{a:node('a','done'),b:node('b','in_progress'),c:node('c','review'),d:node('d','blocked'),e:node('e','planned')}}
;(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true}),errors=[]
  const open=async(town,reducedMotion='no-preference')=>{
    const page=await browser.newPage({viewport:{width:1500,height:900},reducedMotion})
    page.setDefaultTimeout(8000)
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(({root,pipeline,town})=>{
      const data={root,name:'demo',pipeline}
      window.asked=[]
      window.host={project:async()=>({root,last:0}),plan:async()=>structuredClone(data),branch:async()=>'',where:async()=>root,review:async()=>({}),
        output(){},cycle(){},toggle(){},reveal(){},ask(){},peer(fn){window.receive=fn},messages:async(...a)=>{asked.push(a);return {theme:'dark',town,history:[],peers:[]}},
        shell(op,id){if(op==='open')queueMicrotask(()=>window.receive({id:'n'+id,mode:true,level:'L2'}))}}
      window.say=(n,name,state,step,doing)=>{
        receive({id:'n'+n,mode:true,level:'L2',agent:100+n,name,auto:name,step:step?{root,id:step,next:[]}:null})
        status(n,state);sessions.get(n).doing=doing;queueActivity()
      }
    },{root,pipeline,town})
    await page.goto(pathToFileURL(path.resolve(__dirname,'../workspace/index.html')).href)
    const plan=page.frameLocator('iframe.plan')
    await plan.locator('.graph-node').first().waitFor()
    await page.evaluate(async()=>{for(let i=0;i<2;i++)add(find(1));await new Promise(done=>setTimeout(done,100));select(1)})
    return {page,plan,frame:page.frames().find(f=>f!==page.mainFrame()),art:n=>plan.locator('.actor',{hasText:'n'+n}).locator('.px')}
  }
  const [on,off,calm]=await Promise.all([open(undefined),open(false),open(true,'reduce')])
  const {page,plan,frame,art}=on

  // Words of real screens, recorded on 2026-12-25 (Claude, agy) or taken from Codex's own screen tests.
  const tools=await page.evaluate(()=>[
    ['● Reading 1 file…'],['● Reading a.txt','  ⎿  a.txt','✻ Wandering… (4s · ↓ 307 tokens)'],['  Searched for 1 pattern, read 1 file'],
    ['  Searched for 1 pattern, read 1 file','● Update(a.txt)','  ⎿  Added 1 line, removed 1 line'],['● Running 1 shell command…','  ⎿  $ python --version'],
    ['● Update(a.txt)','● 다 고쳤습니다.'],['● Update(a.txt)','❯ 다음 일을 해줘','✻ Wandering…'],
    ['• Explored','  └ Read final.txt'],['• Exploring','  └ Search Change Approved'],['• Ran echo done','  └ done'],['• Edited sample.txt (+1 -1)','• Working (3s • esc to interrupt)'],['• Updated Plan'],
    ['● Explored 1 file (AGENTS.md) (ctrl+o to expand)','⣾ Reading file...'],['○ Running (python --version) (ctrl+o to expand)'],['● Ran (Get-ChildItem) (ctrl+o to expand)','⣷ Generating...']
  ].map(lines=>toolOn(lines)||''))
  assert.deepEqual(tools,['read','read','search','edit','run','','','read','search','run','edit','plan','read','run',''])

  // Every picture the page can ask for is in the sheet.
  const missing=await page.evaluate(()=>{
    const moves=['idle','walk','float','build','type','read','look','write','ask','rest','cheer','dizzy','sleep']
    const names=['claude','gpt','gemini'].flatMap(who=>moves.map(move=>who+'.'+move))
      .concat(['planned','working','review','blocked','proof','done','shop','tower','machine','lamp','fire','gate','open','letter'].map(name=>'town.'+name))
    return names.filter(name=>!SPRITES.at[name])
  })
  assert.deepEqual(missing,[])

  // The houses show the state of the blocks.
  assert.deepEqual(await plan.locator('.graph-node>.lot>.px').evaluateAll(all=>all.map(el=>el.dataset.art)),['town.done','town.working','town.review','town.blocked','town.planned'])
  assert.equal(await plan.locator('.flow-terminal .px').getAttribute('data-art'),'town.gate')

  // Agents: state and tool choose the move, the block the place.
  await page.evaluate(()=>{say(1,'Claude','running','b','edit');say(2,'Codex','needs','c');say(3,'Antigravity','idle')})
  await plan.locator('.actor small').nth(2).waitFor()
  const arrived=(where,n,id)=>where.waitForFunction(([n,id])=>{
    const agent=[...document.querySelectorAll('.actor')].find(a=>a.lastChild.textContent==='n'+n),block=document.querySelector(`.graph-node[data-node-id=${id}]`)
    const a=agent.getBoundingClientRect(),b=block.getBoundingClientRect()
    return !['walk','float'].includes(agent.querySelector('.px').dataset.art.split('.')[1])&&Math.abs(a.y-b.y)<12&&a.x>b.left&&a.x<b.right
  },[n,id])
  await arrived(frame,1,'b')
  await arrived(frame,2,'c')
  assert.deepEqual([await art(1).getAttribute('data-art'),await art(2).getAttribute('data-art'),await art(3).getAttribute('data-art')],['claude.build','gpt.ask','gemini.rest'])
  assert.match(await plan.locator('.actor',{hasText:'n1'}).getAttribute('data-tip'),/Claude n1 · 코드 고치는 중 · b/)
  assert.ok(await plan.locator('.actor[data-agent=needs] .cry').isVisible())

  // A block that only follows from changed code is marked as a guess, and a change by nobody known keeps its own mark.
  await page.evaluate(()=>{sessions.get(3).guess={root:'C:\\work\\demo',id:'e'};status(3,'running')})
  await plan.locator('.actor small',{hasText:'n3 ?'}).waitFor()
  await frame.evaluate(()=>{activity.edited={a:Date.now()};repaint()})
  assert.ok(await plan.locator('.graph-node[data-node-id=a] .crew [data-agent=edit]').isVisible())

  // Another tool changes the move, another block makes it travel. A redrawn map must not stop that.
  await page.evaluate(()=>say(1,'Claude','running','b','read'))
  await frame.waitForFunction(()=>document.querySelector('.actor .px').dataset.art==='claude.read')
  await page.evaluate(()=>say(1,'Claude','running','d','run'))
  await frame.waitForFunction(()=>document.querySelector('.actor .px').dataset.art==='claude.float')
  await frame.evaluate(()=>renderCanvas())
  assert.equal(await art(1).getAttribute('data-art'),'claude.float')
  await frame.waitForFunction(()=>document.querySelector('.actor .px').dataset.art==='claude.type')
  await page.evaluate(()=>say(1,'Claude','done','d'))
  await frame.waitForFunction(()=>document.querySelector('.actor .px').dataset.art==='claude.cheer')

  // Five at one block: nobody hides another.
  await page.evaluate(async()=>{for(let i=0;i<2;i++)add(find(1));await new Promise(done=>setTimeout(done,100));for(let n=1;n<6;n++)say(n,'Claude','running','b','run')})
  await frame.waitForFunction(()=>{const all=[...document.querySelectorAll('.actor')];return all.length===5&&all.every(a=>a.querySelector('.px').dataset.art==='claude.type')})
  const xs=(await plan.locator('.actor').evaluateAll(all=>all.map(a=>a.getBoundingClientRect().x))).sort((a,b)=>a-b)
  assert.ok(xs.every((x,i)=>!i||x-xs[i-1]>20),'too close: '+xs)

  // The pictures change with the clock, and nothing on either page moves without end: that would redraw the window at the
  // speed of the screen. All five are at work here, which is when it matters.
  const frames=new Set(),beats=new Set()
  for(let i=0;i<20;i++){
    frames.add(await art(1).evaluate(el=>el.style.getPropertyValue('--frame')));beats.add(await frame.evaluate(()=>document.documentElement.hasAttribute('data-beat')))
    await page.waitForTimeout(80)
  }
  assert.deepEqual([frames.size,beats.size],[2,2])
  const endless=()=>document.getAnimations().filter(a=>a.effect.getComputedTiming().endTime===Infinity).map(a=>a.animationName)
  assert.deepEqual([...await page.evaluate(endless),...await frame.evaluate(endless)],[])

  // A message flies as a letter. A click on somebody opens that terminal, also when the map can be dragged.
  await page.evaluate(()=>receive({id:'n2',mode:true,level:'L2',agent:102,name:'Codex',auto:'Codex',step:sessions.get(2).step,letter:{from:'n1',to:'n2'}}))
  await plan.locator('.mail .px').waitFor()
  await plan.locator('.mail .px').waitFor({state:'detached'})
  const tag=await plan.locator('.actor',{hasText:'n4'}).locator('small').boundingBox()
  await page.mouse.click(tag.x+tag.width/2,tag.y-20)
  await page.waitForFunction(()=>focus===4)

  // An agent that ends leaves the town. Off: the plain map with faces, remembered by the shell.
  await page.evaluate(()=>say(5,'','idle'))
  await frame.waitForFunction(()=>document.querySelectorAll('.actor').length===4)
  await plan.locator('#townBtn').click()
  await page.waitForFunction(()=>asked.at(-1)[0]==='town'&&asked.at(-1)[1]===false)
  assert.equal(await plan.locator('.px:visible').count(),0)
  assert.ok(await plan.locator('.graph-node .crew .face:visible').count()>0)
  assert.equal(await off.plan.locator('.px').count(),0)
  await off.plan.locator('#townBtn').click()
  assert.ok(await off.plan.locator('.graph-node>.lot').count()===5)

  // The button that follows the work always shows the map: after an agent has become a plain terminal, and with nobody at
  // work on a map that was dragged out of sight. On its way the map must stay a small picture for the GPU.
  const lost=await open(true),seen=()=>lost.frame.evaluate(()=>{
    const w=canvasWrap.getBoundingClientRect()
    return [...document.querySelectorAll('.graph-node')].filter(el=>{const r=el.getBoundingClientRect();return r.right>w.left&&r.left<w.right&&r.bottom>w.top&&r.top<w.bottom}).length
  })
  await lost.page.evaluate(()=>say(1,'Claude','running','c','edit'))
  await lost.art(1).waitFor()
  await lost.page.evaluate(()=>{receive({id:'n1',mode:true,level:'L2',agent:0,name:'Terminal',auto:'',step:sessions.get(1).step});status(1,'running')})
  await lost.plan.locator('.actor .face').waitFor()
  await lost.page.evaluate(()=>say(1,'Codex','running','c','edit'))
  await lost.frame.waitForFunction(()=>document.querySelector('.actor .px')?.dataset.art==='gpt.build')
  const layers=await lost.page.context().newCDPSession(lost.page);let largest=0
  layers.on('LayerTree.layerTreeDidChange',({layers=[]})=>{for(const l of layers)largest=Math.max(largest,l.width,l.height)})
  await layers.send('LayerTree.enable')
  const away=()=>lost.frame.evaluate(()=>{steer();viewState.userMoved=true;viewState.panY=-3000;applyCanvasTransform()})
  await away()
  assert.equal(await seen(),0)
  await lost.plan.locator('#followBtn').click()
  await lost.page.waitForTimeout(500)
  assert.ok(await seen()>0)
  assert.ok(largest>0&&largest<6000,'layer of '+largest+' px')
  await lost.frame.evaluate(()=>{state.data.nodes.b.status='planned';activity.agents=[];activity.edited={};chase()})
  await away()
  await lost.plan.locator('#followBtn').click()
  await lost.page.waitForTimeout(500)
  assert.equal(await seen(),5)
  assert.equal(await lost.plan.locator('#followBtn').getAttribute('aria-pressed'),'true')

  // Smaller and larger again with the buttons: what is in the middle stays there, also at the end of a long path.
  const middle=()=>lost.frame.evaluate(()=>(canvasWrap.clientHeight/2-viewState.panY)/viewState.zoom)
  await lost.frame.evaluate(()=>{viewState.zoom=1.5;viewState.panY=-900;applyCanvasTransform()})
  const kept=await middle()
  for(let i=0;i<6;i++)await lost.plan.locator('#zoomOutBtn').click()
  assert.ok(Math.abs(await middle()-kept)<1)

  // Without motion everybody is simply where it belongs.
  await calm.page.evaluate(()=>say(1,'Claude','running','b','edit'))
  await calm.plan.locator('.actor small').first().waitFor()
  await calm.page.evaluate(()=>say(1,'Claude','running','d','edit'))
  await arrived(calm.frame,1,'d')
  assert.equal(await calm.art(1).getAttribute('data-art'),'claude.build')
  assert.equal(await calm.frame.evaluate(()=>document.querySelector('.folk').getAnimations({subtree:true}).length),0)
  assert.ok(await calm.frame.evaluate(()=>[...document.querySelectorAll('.px')].every(el=>el.style.getPropertyValue('--frame')==='0')))

  assert.deepEqual(errors,[])
  await browser.close()
  console.log('town: ok')
})().catch(e=>{console.error(e);process.exit(1)})
