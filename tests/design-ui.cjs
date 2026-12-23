// Run with node tests/design-ui.cjs [project folder]. No Electron or terminal processes.
const assert=require('node:assert/strict')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require('playwright-core')
const {design}=require('../workspace/project.cjs')
const data=process.argv[2]?design(path.resolve(process.argv[2])):{
  root:'fixture',name:'Test',pipeline:{
    nodes:{a:{id:'a',name:'Scene',note:'',status:'done'},b:{id:'b',name:'Review',note:'',status:'review'}},
    features:[{id:'f',name:'Feature',paths:[{label:'Main',steps:['a','b']}]}]
  }
}
assert.ok(data.pipeline,data.error)
;(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true})
  try{
    const page=await browser.newPage()
    page.setDefaultTimeout(4500)
    const errors=[]
    page.on('pageerror',e=>{errors.push(e.message);console.error(e)})
    await page.addInitScript(data=>{
      window.testData=data
      window.host={
        project:async()=>({root:data.root,last:0}),plan:async()=>data,
        output(){},cycle(){},toggle(){},reveal(){},peer(fn){window.receive=fn},
        messages:async()=>({theme:'dark',history:[],peers:[]}),
        shell(op,id,value){
          if(op==='open'||op==='level')queueMicrotask(()=>window.receive({id:'n'+id,mode:true,level:value==='L4'?'L4':'L2'}))
        }
      }
    },data)
    await page.goto(pathToFileURL(path.resolve(__dirname,'../workspace/index.html')).href)
    const frame=page.frameLocator('iframe.plan')
    const card=frame.locator('.graph-node').first()
    await card.waitFor()
    const current=data.pipeline.features[0].paths[0].steps[0]
    await page.evaluate(id=>window.receive({id:'n1',mode:true,step:{root:testData.root,id}}),current)
    await frame.locator('.graph-node.working').first().waitFor()
    await page.evaluate(id=>window.receive({id:'n1',mode:true,step:{root:'unrelated',id}}),current)
    await frame.locator('.graph-node.working').first().waitFor({state:'detached'})
    await page.evaluate(()=>window.receive({id:'n1',mode:true,step:null}))
    await frame.locator('.graph-node.working').first().waitFor({state:'detached'})
    const goal=frame.locator('#goalToggle'), count=frame.locator('#goalCount')
    if(data.pipeline.goal){
      assert.equal(await goal.getAttribute('title'),data.pipeline.goal)
      await goal.click()
      assert.equal(await frame.locator('#criteria button').count(),data.pipeline.criteria.length)
    }else assert.equal(await goal.isVisible(),false)
    if(process.env.NARA_SCREENSHOT){
      await frame.locator('html[data-theme=dark]').waitFor()
      await frame.locator('body').evaluate(async()=>{await document.fonts.ready})
      await page.waitForTimeout(1200)
      await page.screenshot({path:process.env.NARA_SCREENSHOT,animations:'disabled'})
    }
    if(data.pipeline.goal){
      const pending=frame.locator('#criteria [data-complete=false]').first()
      if(await pending.count()){
        const target=await pending.getAttribute('title')
        await pending.click()
        assert.equal(await frame.locator('.inspector-name').textContent(),target)
        await frame.locator('#closeDrawer').click()
      }else await goal.click()
    }
    await card.click()
    await frame.locator('#drawer:not([hidden])').waitFor()
    await frame.locator('#closeDrawer').click()
    await card.click()
    await frame.locator('body').click({position:{x:3,y:3}})
    await frame.locator('#drawer').waitFor({state:'hidden'})
    await page.click('summary')
    await page.selectOption('#level','L4')
    await page.click('button[data-theme=light]')
    assert.equal(await page.inputValue('#level'),'L4')
    await frame.locator('html[data-theme=light]').waitFor()
    await page.keyboard.press('Escape')
    const divider=page.locator('.handle').first()
    const box=await divider.boundingBox()
    await page.mouse.move(box.x+2,box.y+40)
    await page.mouse.down()
    await page.mouse.move(508,200)
    await page.mouse.up()
    assert.equal((await divider.boundingBox()).x,508)
    if(process.argv[2]){
      const fs=require('node:fs')
      const pngs=['pier','shore','path'].map(n=>path.join(data.root,'renders',n+'.png'))
      if(pngs.every(f=>fs.existsSync(f))){
        await page.setInputFiles('#images',pngs)
        await page.locator('#resultImage').evaluate(img=>img.decode())
        await page.click('#nextImage')
        assert.match(await page.textContent('#caption'),/shore.png/)
        await page.keyboard.press('Escape')
      }
    }
    await card.click()
    await frame.locator('#newNoteBody').fill('draft')
    // A pending criterion can move the viewport to a different feature.
    const visibleId=await card.getAttribute('data-node-id')
    await page.evaluate(id=>{testData.pipeline.nodes[id].status='in_progress'},visibleId)
    await frame.locator('.working').first().waitFor()
    assert.equal(await frame.locator('#newNoteBody').inputValue(),'draft')
    // Simulate progress in the browser only, leaving the source project untouched.
    await page.evaluate(()=>{
      const p=testData.pipeline, id=Object.keys(p.nodes)[0]
      p.goal='Walk'
      p.criteria=[{label:'Verify',steps:[id],requireVerification:true},{label:'Missing',steps:['unknown']}]
      p.nodes[id].status='verified'
      delete p.nodes[id].evidence
    })
    await frame.locator('#goalToggle[title=Walk]').waitFor()
    await frame.locator('#criteria .lamp[data-status=proof]').waitFor({state:'attached'})
    assert.equal(await count.textContent(),'0/2')
    await page.evaluate(()=>{
      const p=testData.pipeline
      Object.values(p.nodes)[0].evidence='browser test'
    })
    await frame.locator('#criteria [data-complete=true]').waitFor({state:'attached'})
    assert.equal(await count.textContent(),'1/2')
    if(process.argv[2]){
      await page.goto(pathToFileURL(path.resolve(__dirname,'../prototypes/neon/index.html')).href+'#open')
      await page.locator('#openProject').waitFor()
      const chooser=page.waitForEvent('filechooser')
      await page.click('#openProject button')
      await (await chooser).setFiles(path.join(data.root,'.dev','pipeline.json'))
      await page.locator('.graph-node').first().waitFor()
      if(data.pipeline.goal)assert.equal(await page.textContent('#goal'),data.pipeline.goal)
    }
    assert.deepEqual(errors,[])
    console.log('PASS',Object.keys(data.pipeline.nodes).length,'nodes, drawer, settings, divider, progress')
  }finally{await browser.close()}
})()
