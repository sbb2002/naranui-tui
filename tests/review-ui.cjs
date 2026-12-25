const assert=require('node:assert/strict')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require('playwright-core')
;(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true})
  try{
    const page=await browser.newPage({viewport:{width:1240,height:810}})
    page.setDefaultTimeout(4500)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(()=>{
      const nodes=Object.fromEntries(['풍경 불러오기','산책 속도 조정','카메라 이동','시점 전환'].map((name,i)=>['a'+i,
        {id:'a'+i,name,note:i===1?'방향키로 걸을 때 속도를 조절한다.':'장면을 구성한다.',status:'done'}]))
      Object.assign(nodes.a1,{file:'walk.js',start:1,end:8,digest:'a'.repeat(64),anchor:'@file'})
      const pipeline={nodes,goal:'해변 산책',criteria:[{label:'이동',steps:['a1']}],
        features:[{name:'해변 산책',id:'walk',paths:[{label:'기본 경로',steps:Object.keys(nodes)},{label:'시점만',steps:['a0','a3']}]}]}
      const prev=structuredClone(pipeline)
      prev.nodes.a1.note='일정한 속도로 걷는다.'
      prev.nodes.old={id:'old',name:'정지 화면',note:'사진',status:'done'}
      delete prev.nodes.a3
      prev.features[0].paths[0].steps.pop()
      prev.features[0].paths.pop()
      const data={root:'fixture',name:'산책',pipeline,check:{base:{at:Date.now(),data:prev},issues:{a1:{warning:'코드 변경'}}}}
      window.host={project:async()=>({root:data.root,last:0}),plan:async()=>data,
        output(){},cycle(){},toggle(){},reveal(){},ask(){},peer(){},shell(){},branch:async()=>'',
        messages:async()=>({theme:'dark',history:[],peers:[]}),
        review:async(action,dir,id,payload)=>{
          if(action==='prepare')return {context:nodes[id],revision:'abc',targets:[{id:'n1',name:'Claude',level:'L4',agent:2}]}
          if(action==='send'){window.sent=payload;return {delivery:'submitted'}}
          if(action==='save')return data.check.base={at:Date.now(),data:pipeline}
        }}
    })
    await page.goto(pathToFileURL(path.resolve(__dirname,'../workspace/index.html')).href)
    const panel=page.locator('iframe.plan'),f=panel.contentFrame(),el=s=>f.locator(s)
    const size=async(w,h)=>{
      await page.addStyleTag({content:'iframe.plan{inset:0 auto auto 0!important;width:'+w+'px!important;height:'+h+'px!important;z-index:100!important}'})
      await page.waitForTimeout(260)
    }
    const card=el('[data-node-id=a1].graph-node')
    await card.waitFor()
    await size(420,760)
    await card.click()
    await page.waitForTimeout(250)
    const drawer=el('#drawer')
    const still=()=>drawer.evaluate(e=>Promise.all(e.getAnimations().map(a=>a.finished.catch(()=>{}))))
    await still()
    const tall=await drawer.boundingBox()
    assert.ok(tall.width>=410&&tall.y>240&&tall.y+tall.height>=755,JSON.stringify(tall))
    // Expand drawer to 100% height in portrait via button & restore, then drag handle down to close
    await el('#expandDrawer').click()
    await still()
    const expandedTall=await drawer.boundingBox()
    assert.ok(expandedTall.height>tall.height+100,JSON.stringify({tall,expandedTall}))
    await el('#expandDrawer').click()
    await still()
    // A short pull up fills the height, as in the changes sheet
    const at=await el('#drawerHandle').boundingBox()
    await page.mouse.move(at.x+at.width/2,at.y+at.height/2)
    await page.mouse.down()
    await page.mouse.move(at.x+at.width/2,at.y-50,{steps:6})
    await page.mouse.up()
    await still()
    assert.deepEqual(await drawer.boundingBox(),expandedTall)
    const hBox=await el('#drawerHandle').boundingBox()
    await page.mouse.move(hBox.x+hBox.width/2,hBox.y+hBox.height/2)
    await page.mouse.down()
    await page.mouse.move(hBox.x+hBox.width/2,730,{steps:6})
    await page.mouse.up()
    await drawer.waitFor({state:'hidden'})
    await card.click()
    await page.waitForTimeout(200)
    assert.match(await el('.sourceCheck').textContent(),/코드 변경/)
    assert.equal(await el('#goalCount').textContent(),'0/1')
    const shot=async key=>{if(process.env.SHOTS)await panel.screenshot({animations:'disabled',path:path.join(process.env.SHOTS,key+'.png')})}
    await shot('reviewTall')
    await el('#editBlock').click()
    await page.fill('#requestBody','느리게')
    await page.click('#sendRequest')
    await page.waitForFunction(()=>window.sent)
    assert.equal(await page.evaluate(()=>sent.request),'느리게')
    await page.click('#dismissRequest')
    await size(1140,220)
    await el('#pathPick').waitFor()
    const wide=await drawer.boundingBox()
    assert.ok(wide.x>700&&wide.height>150,JSON.stringify(wide))
    assert.ok((await el('#canvasWrap').boundingBox()).height>=165)
    await shot('reviewWide')
    await el('#closeDrawer').click()
    await size(850,540)
    // A way without a condition: the card says so, and hands an agent the words to have it written down.
    await el('.filter-chip').first().click()
    await el('.flow-diamond').click()
    await el('#branch .btn').click()
    await page.locator('#blockRequest[open]').waitFor()
    assert.equal(await page.inputValue('#requestBody'),'설계도 ‘해변 산책’의 경로 ‘기본 경로’, ‘시점만’에 언제 그 길로 가는지 "when"으로 적어 줘.')
    assert.match(await page.textContent('#blockName'),/풍경 불러오기/)
    await page.click('#dismissRequest')
    await el('#changeToggle').click()
    await el('#changes:popover-open').waitFor()
    // The sheet snaps: a short pull up fills the height, a short pull down closes it, less than that changes nothing.
    const sheet=async()=>{
      await el('#changes').evaluate(e=>Promise.all(e.getAnimations().map(a=>a.finished.catch(()=>{}))))
      return el('#changes').boundingBox()
    }
    const pull=async way=>{
      const b=await el('#changesHandle').boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2
      await page.mouse.move(x,y)
      await page.mouse.down()
      await page.mouse.move(x,y+way,{steps:6})
      const cue=await el('#changes').getAttribute('data-pull')
      await page.waitForTimeout(120) // held still: the length counts, not the speed
      await page.mouse.up()
      return cue
    }
    const half=await sheet(),reopen=async()=>{await el('#changes').waitFor({state:'hidden'});await el('#changeToggle').click();assert.deepEqual(await sheet(),half)}
    assert.equal(await pull(-20),'')
    assert.deepEqual(await sheet(),half)
    assert.equal(await pull(-60),'up')
    const full=await sheet()
    assert.ok(full.height===540&&half.height<400,JSON.stringify({half,full}))
    assert.equal(await pull(60),'down')
    await reopen()
    // The same with the keyboard and the button
    await el('#changesHandle').press('ArrowUp')
    assert.deepEqual(await sheet(),full)
    await el('#changesHandle').press('ArrowDown')
    await reopen()
    await el('#expandChanges').click()
    assert.deepEqual(await sheet(),full)
    await el('#expandChanges').click()
    assert.deepEqual(await sheet(),half)
    // Only what changed: neither the condition that is the same, nor a path as a wall of text.
    assert.deepEqual(await el('#changeList .changeRow').evaluateAll(all=>all.map(e=>e.dataset.change+' '+e.querySelector('strong,button').textContent)),
      ['changed 경로 수정 · 해변 산책 · 기본 경로','added 경로 추가 · 해변 산책 · 시점만','changed 수정 · 산책 속도 조정','added 추가 · 시점 전환','removed 삭제 · 정지 화면'])
    assert.deepEqual(await el('#changeList ins b').allTextContents(),['시점 전환'],'the step that is new')
    await shot('reviewChanges')
    await el('#saveBaseline').click()
    await el('#saveBaseline').click()
    await el('#changeList [data-change=warning]').waitFor()
    // Drag #changesHandle down to close bottom-sheet changes popover
    const chHandle=await el('#changesHandle').boundingBox()
    await page.mouse.move(chHandle.x+chHandle.width/2,chHandle.y+chHandle.height/2)
    await page.mouse.down()
    await page.mouse.move(chHandle.x+chHandle.width/2,520,{steps:6})
    await page.mouse.up()
    await el('#changes').waitFor({state:'hidden'})
    assert.deepEqual(errors,[])
    console.log('PASS bottom sheet, compact header, side drawer, edit, comparison, persistent warning')
  }finally{await browser.close()}
})()
