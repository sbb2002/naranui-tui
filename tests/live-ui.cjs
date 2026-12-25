// Agents on the design map: faces, states, following the work, lamp texts, search light. Chrome only.
const assert=require('node:assert/strict')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require('playwright-core')
;(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true})
  try{
    const page=await browser.newPage({viewport:{width:1400,height:900}})
    page.setDefaultTimeout(4500)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(()=>{
      const block=(id,status='planned')=>[id,{id,name:'블록 '+id,note:'설명 '+id,status}]
      const nodes=Object.fromEntries([block('a','done'),...['b','c','d','e'].map(id=>block(id)),...Array.from({length:12},(_,i)=>block('t'+i))])
      const data={root:'C:\\work\\fixture',name:'Test',pipeline:{nodes,features:[
        {id:'move',name:'이동',paths:[{label:'기본',steps:['a','b','c']},{label:'짧게',steps:['a','c']}]},
        {id:'send',name:'전송',paths:[{label:'기본',steps:['a','d','e']}]},
        ...Array.from({length:12},(_,i)=>({id:'t'+i,name:'긴 이름의 기능 '+i,paths:[{label:'기본',steps:['t'+i]}]}))]}}
      window.testData=data
      window.host={project:async()=>({root:data.root,last:0}),plan:async()=>structuredClone(data),branch:async()=>'',where:async()=>data.root,
        output(){},cycle(){},toggle(){},reveal(){},ask(){},peer(fn){window.receive=fn},messages:async()=>({theme:'dark',history:[],peers:[]}),
        shell(op,id){if(op==='open')queueMicrotask(()=>window.receive({id:'n'+id,mode:true,level:'L2'}))}}
      // What the broker tells about terminal n, and what its screen shows.
      window.say=(n,name,state,...steps)=>{
        receive({id:'n'+n,mode:true,level:'L2',agent:100+n,name,auto:name,step:steps.length?{root:data.root,id:steps[0],next:steps.slice(1)}:null})
        status(n,state)
      }
    })
    await page.goto(pathToFileURL(path.resolve(__dirname,'../workspace/index.html')).href)
    const f=page.frameLocator('iframe.plan'),el=s=>f.locator(s)
    await el('.graph-node').first().waitFor()
    await require('./ready.cjs')(page,f)
    const say=(...a)=>page.evaluate(a=>say(...a),a)
    const until=async(what,check)=>{for(const end=Date.now()+4500;!await check();await page.waitForTimeout(30))if(Date.now()>end)throw Error('timeout: '+what)}
    const tab=()=>el('.feature-card.active').evaluate(e=>state.activeFeatureId)
    const shows=id=>until('the map to open '+id,async()=>await tab()===id)
    const stays=async(id,why)=>{await page.waitForTimeout(250);assert.equal(await tab(),id,why)}
    const following=()=>el('#followBtn').getAttribute('aria-pressed')
    assert.equal(await el('#activity').isVisible(),false,'nobody works yet')
    assert.equal(await el('.flow-terminal').getAttribute('data-status'),'planned')

    // Two agents at once, one more without a report
    await page.evaluate(async()=>{for(let i=0;i<3;i++)add(find(1));await new Promise(done=>setTimeout(done,50));select(1)})
    await say(1,'Claude','running','b','c')
    await el('.graph-node.working[data-node-id=b]').waitFor()
    assert.equal(await tab(),'move')
    await say(2,'Codex','running','d')
    await shows('send')
    await say(3,'Antigravity','running')
    await say(4,'Aider','needs','e')
    const chips=el('#activity button')
    await until('four agents',async()=>await chips.count()===4)
    assert.deepEqual(await chips.evaluateAll(all=>all.map(b=>[b.dataset.id,b.dataset.agent,b.disabled,b.innerText.replace(/\s+/g,' ').trim()])),
      [['n1','running',false,'블록 b'],['n2','running',false,'블록 d'],['n3','running',true,'단계 미보고'],['n4','needs',false,'블록 e 확인 필요']])
    assert.equal(await chips.first().getAttribute('data-tip'),'Claude n1 · 작업 중 · 블록 b · 다음 블록 c')
    // A face of its own for each of the three, a plain sign for others, the same on the terminal tabs
    const faces=await el('#activity .face').evaluateAll(all=>Promise.all(all.map(async e=>{const i=e.querySelector('img');await i?.decode();return i?.naturalWidth?i.src:''})))
    assert.equal(new Set(faces.slice(0,3)).size,3)
    assert.ok(faces.slice(0,3).every(Boolean)&&!faces[3])
    const tabs=await page.locator('.tab .face').evaluateAll(all=>all.map(e=>e.querySelector('img')?.src||(e.querySelector('svg')?'':'none')))
    assert.deepEqual(tabs,faces)

    // The map goes to the block that starts, and stands still once the user moves it.
    await say(1,'Claude','running','c','b')
    await shows('move')
    assert.equal(await el('.graph-node[data-node-id=c] .crew [data-agent=running]').count(),1)
    assert.equal(await el('.graph-node[data-node-id=b] .crew [data-agent=next]').count(),1)
    assert.equal(await el('.flow-terminal').getAttribute('data-status'),'planned','the end does not take over the running step')
    await el('.feature-card').nth(2).click()
    assert.equal(await following(),'false')
    await say(1,'Claude','running','b')
    await stays('t0','the user chose this tab')
    await el('#followBtn').click()
    await shows('move')
    assert.equal(await following(),'true')
    // Only one agent
    await chips.nth(1).click()
    await shows('send')
    await say(1,'Claude','running','c')
    await stays('send','follows n2 only')
    await say(2,'Codex','running','a')
    await stays('send','the block is on this path, too')
    await chips.first().click()
    await shows('move')
    // The compact header keeps the faces.
    await page.setViewportSize({width:2600,height:300})
    await el('#livePick').waitFor()
    assert.equal(await el('#livePick img').count(),3)
    await el('#livePick button').nth(3).click()
    await shows('send')
    assert.equal(await el('.topbar #canvasBar').count(),1,'no line of its own in a low pane')
    await page.setViewportSize({width:1400,height:900})
    await el('.canvas-toolbar #canvasBar').waitFor()
    await chips.first().click()
    await shows('move')
    // An open block is not taken away. The move comes when it is closed.
    await el('.graph-node[data-node-id=a]').click()
    await el('#drawer:not([hidden])').waitFor()
    await say(1,'Claude','running','e')
    await stays('move','a block is open')
    await el('#closeDrawer').click()
    await shows('send')
    // The detail tells who is on the block, one click from the terminal, and does not lie on it.
    await say(1,'Claude','running','e')
    for(const [width,height] of [[1400,900],[1400,560],[2400,700]]){
      await page.setViewportSize({width,height})
      await el('.graph-node[data-node-id=e]').click()
      const free=()=>el('#drawer').evaluate(d=>{
        const a=d.getBoundingClientRect(),b=document.querySelector('.graph-node.selected').getBoundingClientRect(),c=document.querySelector('#canvasWrap').getBoundingClientRect()
        return b.top>=c.top&&b.left>=c.left&&(b.bottom<=a.top||b.right<=a.left)
      })
      await until('the open block to be seen at '+width+'x'+height,free)
      await el('#closeDrawer').click()
    }
    await page.setViewportSize({width:1400,height:900})
    await el('.graph-node[data-node-id=e]').click()
    const crew=el('#blockCrew button')
    assert.deepEqual(await crew.allInnerTexts(),['Claude','Aider'])
    assert.match(await crew.last().getAttribute('data-tip'),/^Aider n4 · 확인 필요/)
    assert.notEqual(await page.evaluate(()=>focus),4)
    await crew.last().click()
    await page.waitForFunction(()=>focus===4)
    await page.evaluate(()=>select(1))
    await el('#closeDrawer').click()
    // The sign of the one who waits needs no pictures.
    assert.equal(await el('#activity [data-agent=needs] .face').evaluate(e=>getComputedStyle(e,'::after').content),'"!"')
    // A change of state alone keeps the blocks, their focus and the view.
    await el('.graph-node[data-node-id=a]').focus()
    await say(1,'Claude','needs','e')
    await until('the new state',async()=>await chips.first().getAttribute('data-agent')==='needs')
    assert.equal(await el('.graph-node:focus').getAttribute('data-node-id'),'a')
    assert.equal(await el('.graph-node[data-node-id=e] .crew [data-agent=needs]').count(),2)

    // Lamps explain themselves.
    const tip=async(target,text)=>{await target.hover();await until('tip '+text,async()=>await el('#tip.show').count()&&await el('#tip').textContent()===text)}
    await tip(el('.graph-node[data-node-id=e] .lamp'),'예정 · Claude n1 확인 필요 · Aider n4 확인 필요')
    await say(1,'Claude','running','e')
    await tip(el('.graph-node[data-node-id=e] .lamp'),'작업 중 · Claude n1 · Aider n4 확인 필요')
    await tip(el('.graph-node[data-node-id=d] .lamp'),'예정')
    await tip(el('.flow-terminal .lamp'),'아직 끝나지 않음 · 0/3 단계 완료')
    await page.evaluate(()=>{for(const n of [1,2,3,4])say(n,'Claude','idle');for(const id of ['a','d','e'])testData.pipeline.nodes[id].status='done'})
    await el('.flow-terminal[data-status=done]').waitFor()
    await tip(el('.flow-terminal .lamp'),'모든 단계 완료')

    // Tabs on one line without a scrollbar, the wheel moves them.
    const line=el('#featureList')
    assert.equal(await line.evaluate(e=>getComputedStyle(e).scrollbarWidth),'none')
    const at=()=>line.evaluate(e=>e.scrollLeft),from=await at()
    await line.hover()
    await page.mouse.wheel(0,240)
    await until('the tabs to move',async()=>await at()>from+100)
    // So does a drag, and letting go does not choose the tab below.
    await page.waitForTimeout(500)
    const row=await line.boundingBox(),wheeled=await at(),chosen=await line.locator('.active').textContent()
    await page.mouse.move(row.x+40,row.y+row.height/2)
    await page.mouse.down()
    await page.mouse.move(row.x+110,row.y+row.height/2,{steps:5})
    await page.mouse.up()
    assert.ok(Math.abs(wheeled-await at()-70)<2,'dragged by '+(wheeled-await at()))
    assert.equal(await line.locator('.active').textContent(),chosen)

    // Search on the line of the zoom bar. Everything is darker, only the block pointed at is lit.
    const shade=()=>el('#graphStage').evaluate(e=>Number(getComputedStyle(e,'::before').opacity))
    assert.equal(await shade(),0)
    const view=()=>el('#graphStage').evaluate(e=>e.style.transform),before=await view()
    const small=await el('#canvasSearch').boundingBox()
    await el('#searchInput').click()
    await page.keyboard.type('블록 d') // while the field is still opening
    assert.equal(await el('#searchInput').inputValue(),'블록 d')
    await until('the darker map',async()=>await shade()===1)
    await until('the wide field',async()=>(await el('#canvasSearch').boundingBox()).width>150)
    const wide=await el('#canvasSearch').boundingBox(),bar=await el('.canvas-menu').boundingBox()
    assert.ok(small.width<40&&Math.abs(wide.y-bar.y)<2&&wide.x>bar.x+bar.width&&Math.abs(wide.x+wide.width-small.x-small.width)<2,JSON.stringify({small,wide,bar}))
    await el('.node-index-item').first().waitFor()
    assert.equal(await el('.graph-node.dimmed').count(),2)
    assert.equal(await el('.lit').count(),0)
    await el('.node-index-item').first().hover()
    assert.equal(await el('.graph-node.lit').getAttribute('data-node-id'),'d')
    const size=page.viewportSize()
    for(const [width,height] of [[1400,900],[2400,340]]){
      await page.setViewportSize({width,height})
      const free=()=>el('#canvasWrap').evaluate(wrap=>{
        const list=document.querySelector('#results').getBoundingClientRect(),c=wrap.getBoundingClientRect()
        return list.width>270&&[...wrap.querySelectorAll('.graph-node')].every(n=>{
          const b=n.getBoundingClientRect()
          return b.left>=c.left&&b.right<=c.right&&b.top>=c.top&&b.bottom<=c.bottom&&(b.top>=list.bottom||b.right<=list.left)
        })
      })
      await until('every block to be seen outside the list, height '+height,free)
    }
    await page.setViewportSize(size)
    await page.keyboard.press('Escape')
    await until('the old view',async()=>await shade()===0&&await view()===before)
    assert.equal(await el('.dimmed').count(),0)
    assert.deepEqual(errors,[])
    console.log('PASS agents, faces, following, lamp texts, end block, tabs, search light')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
