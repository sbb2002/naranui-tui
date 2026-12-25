// Chrome-only regression for repeated steps, and for where paths part and meet in the comparison.
const assert=require('node:assert/strict')
const {chromium}=require('playwright-core')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const data={
  goal:'Walk',criteria:[{label:'Landscape',steps:['a','b'],feature:'main'},{label:'Web',steps:['c','d']},{label:'Swim',steps:['s']}],
  nodes:{
    ...Object.fromEntries(['a','b','c','d'].map((id,i)=>[id,{id,name:'Block '+id,note:'Details '+id,status:['done','done','in_progress','planned'][i]}])),
    s:{id:'s',name:'Swim',note:'Water branch',status:'done'}
  },
  features:[
    {id:'main',name:'Landscape',paths:[
      {label:'Main',role:'primary',steps:['a','b','c','d']},{label:'Revision',role:'fallback',when:'수정 시',steps:['b','a','b']},
      {label:'Retry',steps:['d','d','c']}
    ]},
    {id:'merge',name:'Walk',paths:[
      {label:'기본',role:'primary',steps:['a','b','c','d']},
      {label:'물에 들어갈 때',role:'fallback',when:'수심 1.3m',steps:['b','s','c','d']}
    ]},
    {id:'extra',name:'Extra',paths:[
      {label:'단일',steps:['a','c','d']},
      {label:'폴백',steps:['b','c','d']}
    ]}
  ]
}
;(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true})
  try{
    const page=await browser.newPage({viewport:{width:448,height:740}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.setDefaultTimeout(5000)
    await page.goto(pathToFileURL(path.resolve(__dirname,'../prototypes/neon/index.html')).href+'#open')
    await page.setInputFiles('#fileInput',{name:'pipeline.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))})
    const route=page.locator('.route'),card=page.locator('.graph-node')
    await card.first().waitFor()
    const inspect=async(tall,expected)=>{
      const paths=await route.evaluateAll(lanes=>lanes.map(lane=>({
        arrows:lane.querySelectorAll('.route-box .flow-arrow').length,
        forks:lane.querySelectorAll('.flow-diamond').length,
        boxes:[...lane.querySelectorAll('.graph-node')].map(n=>({id:n.dataset.nodeId,...n.getBoundingClientRect().toJSON()}))
      })))
      assert.equal(paths.length,expected.length)
      paths.forEach(({boxes,arrows,forks},i)=>{
        assert.deepEqual(boxes.map(b=>b.id),expected[i].steps)
        assert.equal(arrows,Math.max(0,boxes.length+forks-1))
        boxes.slice(1).forEach((b,j)=>{
          const a=boxes[j]
          assert.ok(tall?b.top>a.bottom&&b.x===a.x:b.left>a.right&&b.y===a.y)
        })
      })
      const all=paths.flatMap(p=>p.boxes)
      for(let i=0;i<all.length;i++)for(const b of all.slice(i+1)){
        const a=all[i]
        assert.ok(a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top)
      }
    }
    const paths=data.features[0].paths
    await inspect(true,[paths[0]])
    // The end is done only after every step, and never shows the state of a single one.
    const end=page.locator('.flow-terminal')
    assert.equal(await end.getAttribute('data-status'),'planned','a step is still in work')
    assert.equal(await end.locator('.lamp').getAttribute('data-status'),'planned')
    const box=await card.first().boundingBox()
    await page.click('#goalToggle')
    assert.deepEqual(await card.first().boundingBox(),box)
    assert.equal(await page.textContent('#goalCount'),'2/3')
    assert.equal(await page.locator('#legend .lamp').count(),6)
    assert.equal(await page.locator('#criteria .lamp[data-status=working]').count(),1)
    // Exclusive tab criteria assignment: sum of tab badges equals total valid criteria (3)
    const tabTotals=await page.locator('.feature-card .tab-criteria-badge').evaluateAll(els=>els.map(e=>Number(e.textContent.split('/')[1])))
    assert.equal(tabTotals.reduce((a,b)=>a+b,0),3,JSON.stringify(tabTotals))
    assert.equal(await page.locator('.feature-card.working').count(),3)
    await page.keyboard.press('Escape')
    await page.click('.filter-chip:first-child')
    // Main goes a b c d. Revision only repeats a and b: a line back, no blocks of its own. Retry shares d and goes on alone.
    const lanes=[paths[0],{steps:[]},{steps:['d','c']}].sort((x,y)=>(y===paths[0])-(x===paths[0])||y.steps.length-x.steps.length)
    await inspect(true,lanes)
    assert.equal(await page.locator('.graph-node.working').count(),2)
    assert.equal(await page.locator('.flow-diamond').count(),2)
    assert.deepEqual(await page.locator('.flow-curve').evaluateAll(all=>all.map(e=>e.dataset.path+e.dataset.kind)),['2fork','1join'])
    assert.equal(await page.locator('.flow-terminal').count(),2)
    assert.equal(await page.locator('.route[data-path-index]').count(),3)
    // The paths that end by themselves end with '종료' aligned at bottom with equal height
    const portTerms=await page.locator('.flow-terminal').evaluateAll(els=>els.map(e=>({text:e.textContent.trim(),...e.getBoundingClientRect().toJSON()})))
    assert.equal(portTerms[0].text,'종료')
    assert.equal(portTerms[1].text,'종료')
    assert.deepEqual(await page.locator('.flow-terminal').evaluateAll(els=>els.map(e=>e.dataset.status)),['planned','planned'])
    assert.ok(Math.abs(portTerms[0].bottom-portTerms[1].bottom)<=2&&Math.abs(portTerms[0].height-portTerms[1].height)<=2,JSON.stringify(portTerms))
    await page.setViewportSize({width:1100,height:485})
    await inspect(false,lanes)
    const landTerms=await page.locator('.flow-terminal').evaluateAll(els=>els.map(e=>({text:e.textContent.trim(),...e.getBoundingClientRect().toJSON()})))
    assert.ok(Math.abs(landTerms[0].right-landTerms[1].right)<=2&&Math.abs(landTerms[0].height-landTerms[1].height)<=2,JSON.stringify(landTerms))
    // 0 off-screen blocks, 0 menu overlaps, the menu above the map, names that can be read, and SVG curve contact across 480x900 & 1000x480 x 3 tabs x (primary, all)
    for(const [w,h] of [[480,900],[1000,480]]){
      await page.setViewportSize({width:w,height:h})
      const tall=h>w
      for(let fi=0;fi<data.features.length;fi++){
        await page.locator('.feature-card').nth(fi).click()
        for(const all of [false,true]){
          await page.locator('.filter-chip').nth(all?0:1).click()
          await page.waitForTimeout(80)
          const metrics=await page.evaluate((tall)=>{
            const c=document.querySelector('#canvasWrap').getBoundingClientRect()
            const m=document.querySelector('.canvas-menu').getBoundingClientRect()
            const els=[...document.querySelectorAll('.graph-node,.flow-terminal,.flow-diamond,.route-box')]
            const off=els.filter(e=>{
              const r=e.getBoundingClientRect()
              return r.left<c.left-1||r.right>c.right+1||r.top<c.top-1||r.bottom>c.bottom+1
            }).length
            const overlap=els.filter(e=>{
              const r=e.getBoundingClientRect()
              return r.left<m.right&&m.left<r.right&&r.top<m.bottom&&m.top<r.bottom
            }).length
            const menuAbove=m.bottom<=c.top
            const letters=Math.min(...[...document.querySelectorAll('.node-title')].map(e=>parseFloat(getComputedStyle(e).fontSize)))*viewState.zoom
            const curves=[...document.querySelectorAll('.flow-curve')].map(p=>{
              const ctm=p.getScreenCTM()
              const pt=(len)=>{const s=p.getPointAtLength(len);return {x:s.x*ctm.a+s.y*ctm.c+ctm.e,y:s.x*ctm.b+s.y*ctm.d+ctm.f}}
              const s=pt(0),e=pt(p.getTotalLength())
              // Out of the side of a diamond, or of the box of its own blocks. Into that box, or back to the main path: its line or a block.
              const own=document.querySelector(`.route[data-path-index="${p.dataset.path}"] :is(.route-box,.flow-terminal)`)
              const near=(pt,els)=>Math.min(...els.map(el=>{const r=el.getBoundingClientRect();return Math.hypot(Math.max(r.left-pt.x,0,pt.x-r.right),Math.max(r.top-pt.y,0,pt.y-r.bottom))}))
              const main=[...document.querySelectorAll('.route:has(.flow-diamond) :is(.flow-arrow,.graph-node)')],fork=p.dataset.kind==='fork'
              return {
                startDist:near(s,fork||!own?[...document.querySelectorAll('.flow-diamond')]:[own]),
                endDist:near(e,fork?[own]:main)
              }
            })
            return {off,overlap,menuAbove,letters,curves,routes:document.querySelectorAll('.route[data-path-index]').length,nums:document.querySelectorAll('.graph-node small').length,nodes:document.querySelectorAll('.graph-node').length}
          },tall)
          assert.equal(metrics.off,0,`off-screen blocks at ${w}x${h} feat=${fi} all=${all}`)
          assert.equal(metrics.overlap,0,`menu overlaps block at ${w}x${h} feat=${fi} all=${all}`)
          assert.equal(metrics.menuAbove,true,`menu on the map at ${w}x${h}`)
          assert.ok(metrics.letters>=9.5,`names of ${metrics.letters}px at ${w}x${h} feat=${fi} all=${all}`)
          assert.equal(metrics.nums,metrics.nodes,`step numbers missing at ${w}x${h} feat=${fi} all=${all}`)
          if(all){
            const expectedPaths=data.features[fi].paths.length
            assert.equal(metrics.routes,expectedPaths)
            assert.ok(metrics.curves.length>=expectedPaths-1)
            for(const cv of metrics.curves){
              assert.ok(cv.startDist<=4,`curve start missed diamond: ${JSON.stringify(cv)}`)
              assert.ok(cv.endDist<=4,`curve end missed box entry: ${JSON.stringify(cv)}`)
            }
          }
        }
      }
    }
    // Where paths part is found by the blocks they share. Nothing is called a fallback unless the design says so.
    const fork=(main,path,more)=>page.evaluate(([a,b,more])=>{const f=forkOf({steps:[...a]},{steps:[...b],...more});return f&&[f.at,f.own,f.rest.join(''),f.join]},[main,path,more])
    for(const [main,path,want,more] of [
      ['abcd','xbcd',[0,0,'x',1]],          // two ways to begin, one way on
      ['abcd','bxcd',[2,1,'x',2]],          // a detour that begins at a block in the middle
      ['abcd','abxy',[2,2,'xy',null]],      // an end of its own
      ['abcd','ad',[1,1,'',3]],['abcd','ab',[2,2,'',null]],['abcd','cbc',[3,1,'',1]], // skips, stops early, goes back
      ['abcd','xy',null],['abcd','cd',null],['abcd','abcd',null], // another subject, a part of it, the same
      ['abcd','xy',[0,0,'xy',null],{when:'x'}],['abab','abc',[2,2,'c',null]]
    ])assert.deepEqual(await fork(main,path,more),want,main+' '+path)
    await page.setViewportSize({width:900,height:900})
    await page.locator('.feature-card').nth(1).click()
    await page.locator('.filter-chip').first().click()
    const say=()=>page.locator('#branch .way').evaluateAll(all=>all.map(e=>[...e.children].slice(1).map(c=>c.textContent)))
    await page.locator('.flow-diamond').click()
    assert.equal(await page.textContent('#branch strong'),'‘Block b’ 다음에 갈라짐')
    assert.deepEqual(await say(),[['그 외','기본 → Block c'],['수심 1.3m','물에 들어갈 때 · 폴백 → Swim, ‘Block c’에서 합류']])
    assert.equal(await page.locator('#branch p').count(),0)
    await page.locator('#branch .way').last().click() // the way itself, with the same question on it
    assert.deepEqual(await card.evaluateAll(all=>all.map(e=>e.dataset.nodeId)),['b','s','c','d'])
    assert.equal(await page.textContent('.flow-arrow>.exit'),'수심 1.3m')
    assert.equal(await page.textContent('.flow-diamond>.exit'),'그 외')
    await page.locator('.feature-card').nth(2).click()
    await page.locator('.filter-chip').first().click()
    await page.locator('button.exit').click() // the words on the line open it as well
    assert.deepEqual(await say(),[['단일','→ Block a'],['폴백','→ Block b, ‘Block c’에서 합류']],'the name of a path is no condition')
    assert.equal(await page.locator('#branch p').count(),1)
    await page.keyboard.press('Escape')
    await page.locator('.feature-card').first().click()
    await page.setViewportSize({width:315,height:600})
    await page.selectOption('#pathPick','1')
    await inspect(true,[paths[1]])
    await card.last().click()
    assert.equal(await page.textContent('.inspector-name'),'Block b')
    assert.equal(await page.locator('.graph-node.selected').getAttribute('data-position'),'1-2')
    await page.click('#closeDrawer')
    await page.emulateMedia({reducedMotion:'reduce'})
    await page.selectOption('#pathPick','-1')
    assert.equal(await page.locator('.working').first().evaluate(e=>getComputedStyle(e).animationName),'none')
    assert.deepEqual(errors,[])
    console.log('PASS comparison, repeats, arrows, popover, live lamps, reduced motion')
  }finally{await browser.close()}
})()
