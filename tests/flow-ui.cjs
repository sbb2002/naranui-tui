// Chrome-only regression for repeated steps and independent comparison lanes.
const assert=require('node:assert/strict')
const {chromium}=require('playwright-core')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const data={
  goal:'Walk',criteria:[{label:'Landscape',steps:['a','b'],feature:'main'},{label:'Web',steps:['c','d']}],
  nodes:Object.fromEntries(['a','b','c','d'].map((id,i)=>[id,{id,name:'Block '+id,note:'Details '+id,status:['done','done','in_progress','planned'][i]}])),
  features:[{id:'main',name:'Landscape',paths:[
    {label:'Main',role:'primary',steps:['a','b','c','d']},{label:'Revision',role:'fallback',when:'수정 시',steps:['b','a','b']},
    {label:'Retry',steps:['d','d','c']}
  ]}]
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
        arrows:lane.querySelectorAll('.flow-arrow').length,
        boxes:[...lane.querySelectorAll('.graph-node')].map(n=>({id:n.dataset.nodeId,...n.getBoundingClientRect().toJSON()}))
      })))
      assert.equal(paths.length,expected.length)
      paths.forEach(({boxes,arrows},i)=>{
        assert.deepEqual(boxes.map(b=>b.id),expected[i].steps)
        assert.equal(arrows,boxes.length-1)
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
    const box=await card.first().boundingBox()
    await page.click('#goalToggle')
    assert.deepEqual(await card.first().boundingBox(),box)
    assert.equal(await page.textContent('#goalCount'),'1/2')
    assert.equal(await page.locator('#legend .lamp').count(),6)
    assert.equal(await page.locator('#criteria .lamp[data-status=working]').count(),1)
    assert.equal(await page.locator('#criteria button[data-active-feature=true]').count(),2)
    assert.equal(await page.locator('.feature-card.working').count(),1)
    assert.equal(await page.locator('.feature-card .tab-criteria-badge').textContent(),'1/2')
    await page.keyboard.press('Escape')
    await page.click('.filter-chip:first-child')
    await inspect(true,paths)
    assert.equal(await page.locator('.graph-node.working').count(),2)
    assert.equal(await page.locator('.flow-diamond').count(),2)
    assert.equal(await page.locator('.flow-terminal').count(),3)
    // Portrait compare: COMPLETE A/B/C cells align at bottom with equal height
    const portTerms=await page.locator('.flow-terminal').evaluateAll(els=>els.map(e=>({text:e.textContent.trim(),...e.getBoundingClientRect().toJSON()})))
    assert.equal(portTerms[0].text,'COMPLETE A')
    assert.equal(portTerms[1].text,'COMPLETE B')
    assert.ok(Math.abs(portTerms[0].bottom-portTerms[1].bottom)<=2&&Math.abs(portTerms[0].height-portTerms[1].height)<=2,JSON.stringify(portTerms))
    await page.setViewportSize({width:1100,height:485})
    await inspect(false,paths)
    // Landscape compare: COMPLETE A/B/C cells align at right edge with equal height
    const landTerms=await page.locator('.flow-terminal').evaluateAll(els=>els.map(e=>({text:e.textContent.trim(),...e.getBoundingClientRect().toJSON()})))
    assert.ok(Math.abs(landTerms[0].right-landTerms[1].right)<=2&&Math.abs(landTerms[0].height-landTerms[1].height)<=2,JSON.stringify(landTerms))
    await page.setViewportSize({width:315,height:600})
    await page.selectOption('#pathPick','1')
    await inspect(true,[paths[1]])
    await card.last().click()
    assert.equal(await page.textContent('#selectedIdLabel'),'#b')
    assert.equal(await page.locator('.graph-node.selected').getAttribute('data-position'),'1-2')
    await page.click('#closeDrawer')
    await page.emulateMedia({reducedMotion:'reduce'})
    await page.selectOption('#pathPick','-1')
    assert.equal(await page.locator('.working').first().evaluate(e=>getComputedStyle(e).animationName),'none')
    assert.deepEqual(errors,[])
    console.log('PASS comparison, repeats, arrows, popover, live lamps, reduced motion')
  }finally{await browser.close()}
})()
