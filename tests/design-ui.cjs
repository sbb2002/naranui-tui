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
      window.host={branch:async()=>'',
        project:async()=>({root:data.root,last:0}),plan:async()=>data,
        output(){},cycle(){},toggle(){},reveal(){},ask(){},peer(fn){window.receive=fn},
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
    await require('./ready.cjs')(page,frame)
    const current=data.pipeline.features[0].paths[0].steps[0]
    await page.evaluate(id=>{status(1,'running');window.receive({id:'n1',mode:true,step:{root:testData.root,id}})},current)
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
    await page.check('#level [value=L4]')
    await page.click('button[data-theme=light]')
    assert.equal(await page.inputValue('#level :checked'),'L4')
    // Each row has a title, each icon a name, and the line below explains what is pointed at.
    assert.deepEqual(await page.locator('.rows>span').allTextContents(),['나란히 개발 절차','자동화 단계','설계도 위치','크게 볼 쪽','테마'])
    for(const control of await page.locator('.set :is(button,input)').all())assert.ok(await control.getAttribute('aria-label'))
    await page.hover('[data-mode="axis x first plan"]')
    assert.equal(await page.textContent('#scope'),'설계도를 왼쪽에')
    await page.mouse.move(5,400)
    assert.match(await page.textContent('#scope'),/^L4 자율/)
    await frame.locator('html[data-theme=light]').waitFor()
    await page.keyboard.press('Escape')
    const divider=page.locator('.handle').first()
    const box=await divider.boundingBox()
    await page.mouse.move(box.x+2,box.y+40)
    await page.mouse.down()
    await page.mouse.move(508,200)
    await page.mouse.up()
    assert.equal((await divider.boundingBox()).x,508)
    await require('./ready.cjs')(page,frame)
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
    await frame.locator('#newNoteBody').click()
    await page.keyboard.type('dra')
    // A pending criterion can move the viewport to a different feature.
    const visibleId=await card.getAttribute('data-node-id')
    await page.evaluate(id=>{testData.pipeline.nodes[id].status='in_progress'},visibleId)
    await frame.locator('.working').first().waitFor()
    await page.keyboard.type('ft') // the update leaves the cursor where it is
    assert.equal(await frame.locator('#newNoteBody').inputValue(),'draft')
    // Simulate progress in the browser only, leaving the source project untouched.
    await page.evaluate(()=>{
      const p=testData.pipeline, id=Object.keys(p.nodes)[0]
      p.goal='Walk'
      p.criteria=[{label:'Verify',steps:[id],requireVerification:true},{label:'Missing',steps:['unknown']}]
      p.nodes[id].status='verified'
      delete p.nodes[id].evidence
    })
    await frame.locator('#goalToggle[title$="목표: Walk"]').waitFor()
    await frame.locator('#criteria .lamp[data-status=proof]').waitFor({state:'attached'})
    assert.equal(await count.textContent(),'0/2')
    await page.evaluate(()=>{
      const p=testData.pipeline
      Object.values(p.nodes)[0].evidence='browser test'
    })
    await frame.locator('#criteria [data-complete=true]').waitFor({state:'attached'})
    assert.equal(await count.textContent(),'1/2')

    // A project that waits leads to the terminal that waits, one after another.
    await page.evaluate(()=>{for(let i=0;i<5;i++)add(find(1));status(1,'needs');status(3,'needs');select(5)})
    const row=page.locator('.project .select')
    assert.equal(await row.locator('.status').textContent(),'확인 필요')
    const front=()=>page.evaluate(()=>focus)
    await row.click();assert.equal(await front(),1)
    await row.click();assert.equal(await front(),3)
    // Tabs that do not fit are counted beside the +, which stays free. The number leads to them, to one that waits first.
    const strip=page.locator('.strip[data-active]'),more=strip.locator('.more')
    await page.evaluate(()=>{status(3,'running');select(6)})
    assert.equal(await strip.evaluate(e=>{
      const plus=e.querySelector('.add').getBoundingClientRect(),row=e.querySelector('.tabs').getBoundingClientRect()
      return row.right<=plus.left&&plus.right<=e.getBoundingClientRect().right
    }),true)
    assert.ok(Number.parseInt(await more.textContent())>0)
    assert.equal(await more.getAttribute('data-status'),'needs')
    await more.click();assert.equal(await front(),1)
    await page.evaluate(()=>{for(const n of [2,3,4,5,6])disposeTab(n)})
    assert.equal(await more.isVisible(),false)

    // v0.4.1 checks: status color, working tabs, #tools hit area + history action, notes protocol, canvas menu, user-select
    assert.ok(await card.getAttribute('data-status'))
    assert.equal(await card.evaluate(el=>getComputedStyle(el).userSelect),'none')
    assert.equal(await frame.locator('#drawer .pane-scroll').evaluate(el=>getComputedStyle(el).userSelect),'text')
    // The bar stands above the map, zoom & reset back to auto-fit
    assert.ok(await frame.locator('#canvasBar').evaluate(el=>el.getBoundingClientRect().bottom<=document.querySelector('#canvasWrap').getBoundingClientRect().top))
    const baseZoom=await frame.locator('#zoomResetBtn').textContent()
    await frame.locator('#zoomInBtn').click()
    assert.notEqual(await frame.locator('#zoomResetBtn').textContent(),baseZoom)
    await frame.locator('#fitBtn').click()
    assert.equal(await frame.locator('#zoomResetBtn').textContent(),baseZoom)
    assert.match(await frame.locator('#goalToggle').innerText(),/^COMPLETE\s+\d+\/\d+$/)
    // Colours that tell a state or a path are no part of a theme: they stay what they were before v0.8.
    const told=()=>frame.locator('html').evaluate(root=>{
      const css=getComputedStyle(root),of=name=>css.getPropertyValue('--'+name).trim()
      return ['live','done','review','need','proof','stop','rest','note','observed','curated','path-0','path-1','danger'].map(of).join(' ')
    })
    const set=theme=>frame.locator('html').evaluate((root,theme)=>{const was=root.dataset.theme;root.dataset.theme=theme;return was},theme)
    const states='#46a5ff #24bd93 #dfa423 #dfa423 #ac85ed #ed626c #8a99ac ',was=await set('dark')
    assert.equal(await told(),states+'#74e5ca #9ac6ff #ffd192 #2dd4bf #a78bfa #f87171')
    await set('light')
    assert.equal(await told(),states+'#0f766e #1d4ed8 #b45309 #0f766e #6d28d9 #b91c1c')
    await set(was)
    assert.equal(await frame.locator('.lamp').first().evaluate(el=>getComputedStyle(el).cornerTopLeftShape),'superellipse(1)') // round: a diamond is a branch
    // More menu (#tools) clickable
    await page.evaluate(()=>{
      window.planMessages=[]
      window.addEventListener('message',e=>{if(e.data&&typeof e.data==='object')window.planMessages.push(e.data)})
    })
    await frame.locator('#tools summary').click()
    assert.equal(await frame.locator('#tools').evaluate(el=>el.open),true)
    assert.equal(await frame.locator('#copyNotesBtn').isVisible(),true)
    await page.keyboard.press('Escape')
    // Workspace notes protocol: no author selector, add/edit/delete messages, error preserves draft, HTML escaped
    await card.click()
    assert.equal(await frame.locator('#newNoteAuthor').count(),0)
    const noteNode=await card.getAttribute('data-node-id')
    await frame.locator('#newNoteBody').fill('<img src=x onerror=alert(1)> memo')
    await frame.locator('#noteForm button[type=submit]').click()
    await page.waitForFunction(()=>window.planMessages.some(m=>m.action==='note'&&m.op==='add'))
    const addMsg=await page.evaluate(()=>window.planMessages.find(m=>m.action==='note'&&m.op==='add'))
    assert.equal(addMsg.node,noteNode)
    assert.equal(addMsg.id,undefined)
    // Error notice preserves input
    await page.evaluate(()=>{document.querySelector('iframe.plan').contentWindow.postMessage({notice:'저장 실패'},'*')})
    await frame.locator('#toast.show').waitFor()
    assert.equal(await frame.locator('#newNoteBody').inputValue(),'<img src=x onerror=alert(1)> memo')
    // App pushes updated notes -> renders escaped text and clears submitted draft
    await page.evaluate(({node})=>{
      document.querySelector('iframe.plan').contentWindow.postMessage({
        notes:{[node]:[{id:'n1',author:'user',body:'<img src=x onerror=alert(1)> memo',updatedAt:'14:00'}]}
      },'*')
    },{node:noteNode})
    await frame.locator('#noteList .note-body').waitFor()
    assert.equal(await frame.locator('#noteList .note-body').textContent(),'<img src=x onerror=alert(1)> memo')
    assert.equal(await frame.locator('#noteList img').count(),0)
    // Delete sends op:'delete' without body
    await frame.locator('#noteList [data-del]').click()
    await page.waitForFunction(()=>window.planMessages.some(m=>m.action==='note'&&m.op==='delete'))
    const delMsg=await page.evaluate(()=>window.planMessages.find(m=>m.action==='note'&&m.op==='delete'))
    assert.equal(delMsg.id,'n1')
    assert.equal(delMsg.body,undefined)
    await frame.locator('#closeDrawer').click()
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
