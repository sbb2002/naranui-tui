const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
const {chromium}=require('playwright-core')
const projects=require('../workspace/setup.cjs')
const {design}=require('../workspace/project.cjs')
;(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true})
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'nara-launch-'))
  try{
    const errors=[],page=await browser.newPage({viewport:{width:980,height:720}})
    page.on('pageerror',e=>{errors.push(e);console.error(e)})
    page.setDefaultTimeout(6500)
    let action,chosen=temp
    const ops=[]
    await page.exposeFunction('browseProject',(op,options)=>{
      ops.push(op)
      if(op==='create')return {root:temp}
      try{
        if(op==='make')return projects.setup(options.place,{...options,create:true})
        if(op!=='finish'){
          action=op
          if(!chosen)return {cancelled:true}
          return op==='convert'?projects.inspect(chosen):{root:chosen}
        }
        return action==='open'?{root:chosen}:projects.setup(chosen,{...options,create:false})
      }catch(e){return {error:e.message}}
    })
    await page.exposeFunction('loadPlan',dir=>design(dir))
    await page.addInitScript(temp=>{
      window.openedTabs=[]
      window.host={
        setup:window.browseProject,plan:window.loadPlan,project:async()=>location.hash==='#restore'?
          {root:temp,last:0,terminals:[2,5],activeTab:5,cwds:{2:temp,5:temp+'\\Demo'},dirs:{5:temp+'\\Demo'}}:
          {root:temp,last:0,landing:true,terminals:[]},
        output(fn){window.output=fn},toggle(){},cycle(){},reveal(){},ask(){},peer(){},branch:async()=>'',
        messages:async()=>({theme:'dark',history:[],peers:[]}),
        shell(op,id,dir){if(op==='open')window.openedTabs.push([id,dir])}
      }
    },temp)
    const url=pathToFileURL(path.join(__dirname,'../workspace/index.html')).href
    await page.goto(url)
    await page.waitForSelector('#launcher')
    if(process.env.NARA_SCREENSHOT)await page.screenshot({path:process.env.NARA_SCREENSHOT})
    assert.deepEqual(await page.evaluate(()=>openedTabs),[])
    chosen=null
    await page.click('[data-project=open]')
    assert.ok(await page.isVisible('#launcher'))
    chosen=temp
    await page.click('[data-project=open]')
    await page.waitForSelector('[data-session="1"]')
    assert.deepEqual(await page.evaluate(()=>openedTabs),[[1,temp]])
    assert.equal(await page.locator('iframe.plan').count(),0)
    assert.deepEqual(fs.readdirSync(temp),[])
    await page.click('[data-tab="1"] .end')
    await page.click('#confirmClose [value=close]')
    await page.waitForSelector('#launcher')
    // Name and place are both set in the popup. No folder dialog opens first.
    ops.length=0
    await page.click('[data-project=create]')
    await page.waitForFunction(()=>document.activeElement.id==='projectName')
    assert.deepEqual(ops,['create'])
    await page.fill('#projectName','Demo')
    assert.equal(await page.inputValue('#projectPlace'),temp)
    assert.equal(await page.textContent('#projectPath'),'만들 폴더 · '+path.join(temp,'Demo'))
    for(const wrong of [path.join(temp,'none'),'Demo','\\\\127.0.0.1\\c$']){
      await page.fill('#projectPlace',wrong)
      await page.click('#finishProject')
      await page.getByText('이 PC에 실제로 있는 폴더를 지정하세요.').waitFor()
    }
    assert.deepEqual(fs.readdirSync(temp),[])
    chosen=temp // the button next to the field is only a shortcut for typing the place
    await page.click('#browse')
    await page.waitForFunction(place=>document.getElementById('projectPlace').value===place,temp)
    await page.fill('#projectGoal','Explore')
    await page.selectOption('#defaultLevel','L4')
    await page.uncheck('[value="GEMINI.md"]')
    if(process.env.NARA_FORM)await page.screenshot({path:process.env.NARA_FORM})
    await page.click('#finishProject')
    const frame=page.frameLocator('iframe.plan:visible')
    await frame.locator('#goalToggle').waitFor()
    assert.equal(await frame.locator('#goal').textContent(),'Explore')
    const folder=path.join(temp,'Demo')
    assert.equal(projects.defaults(folder).defaultLevel,'L4')
    assert.ok(!fs.existsSync(path.join(folder,'GEMINI.md')))
    await page.evaluate(()=>output(2,'','normal'))
    await page.waitForSelector('#launcher')
    chosen=folder
    await page.click('[data-project=convert]')
    assert.ok(await page.isDisabled('#defaultLevel'))
    await page.click('#finishProject')
    await frame.locator('#goalToggle').waitFor()
    assert.ok(fs.existsSync(path.join(folder,'GEMINI.md')))
    await page.goto(url+'#restore')
    await page.reload()
    await page.waitForSelector('[data-active="5"]')
    await frame.locator('#goalToggle').waitFor()
    assert.ok(!await page.isVisible('#launcher'))
    assert.deepEqual(await page.evaluate(()=>openedTabs.map(x=>x[0])),[2,5])
    // Each kept terminal comes back under its own project; one from before projects were kept goes to the default.
    assert.deepEqual(await page.locator('.project .name').allTextContents(),[path.basename(temp),'Demo'])
    assert.deepEqual(await page.locator('[data-tab]').evaluateAll(all=>all.map(e=>e.dataset.tab)),['5'])
    assert.deepEqual(errors,[])
    console.log('PASS no initial shell, cancel, folder, close, new, exit, convert, restore focused tab')
  }finally{await browser.close();fs.rmSync(temp,{force:true,recursive:true})}
})()
