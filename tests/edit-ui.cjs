// Code that changes lights its block. Who changed it is only told when a single agent was at work. Chrome only.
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
      const nodes=Object.fromEntries(['a','b','c','d','e'].map(id=>[id,{id,name:'블록 '+id,note:'설명 '+id,status:'planned'}]))
      const data={root:'C:\\work\\fixture',name:'Test',pipeline:{nodes,features:[
        {id:'move',name:'이동',paths:[{label:'기본',steps:['a','b','c']}]},
        {id:'send',name:'전송',paths:[{label:'기본',steps:['a','d','e']}]}]}}
      window.testData=data
      window.host={project:async()=>({root:data.root,last:0}),plan:async()=>structuredClone(data),branch:async()=>'',where:async()=>data.root,
        output(){},cycle(){},toggle(){},reveal(){},peer(fn){window.receive=fn},messages:async()=>({theme:'dark',history:[],peers:[]}),
        shell(op,id){if(op==='open')queueMicrotask(()=>window.receive({id:'n'+id,mode:true,level:'L2'}))}}
      window.say=(n,name,state,...steps)=>{
        receive({id:'n'+n,mode:true,level:'L2',agent:100+n,name,auto:name,step:steps.length?{root:data.root,id:steps[0],next:steps.slice(1)}:null})
        status(n,state)
      }
      // A look at the project in which these blocks have other code than before.
      const code=Object.fromEntries(Object.keys(nodes).map(id=>[id,{link:id+'.js @file',area:'0'}]))
      window.edit=(...ids)=>{for(const id of ids)code[id].area+='1';store({...structuredClone(data),live:structuredClone(code)})}
      window.relink=id=>{code[id].link+='x';edit(id)}
      const clock=Date.now
      window.skew=0
      Date.now=()=>clock()+window.skew
      // What waits a minute runs when the test says so.
      const wait=window.setTimeout
      window.late=[]
      window.setTimeout=(fn,ms,...rest)=>ms<60000||!ms?wait(fn,ms,...rest):late.push(fn)
    })
    await page.goto(pathToFileURL(path.resolve(__dirname,'../workspace/index.html')).href)
    const f=page.frameLocator('iframe.plan'),el=s=>f.locator(s)
    await el('.graph-node').first().waitFor()
    const say=(...a)=>page.evaluate(a=>say(...a),a),edit=(...a)=>page.evaluate(a=>edit(...a),a)
    const until=async(what,check)=>{for(const end=Date.now()+4500;!await check();await page.waitForTimeout(30))if(Date.now()>end)throw Error('timeout: '+what)}
    const shows=id=>until('the map to open '+id,async()=>await el('.feature-card.active').evaluate(()=>state.activeFeatureId)===id)
    const at=(id,who)=>el(`.graph-node[data-node-id=${id}] .crew [data-agent=${who}]`)
    const chips=()=>el('#activity button').evaluateAll(all=>all.map(b=>b.innerText.replace(/\s+/g,' ').trim()))
    const reads=(what,list)=>until(what+' '+list,async()=>JSON.stringify(await chips())===JSON.stringify(list))
    const ring=id=>el(`.graph-node[data-node-id=${id}]`).evaluate(e=>Number(getComputedStyle(e,'::before').opacity))

    // By hand, without any agent: the block lights up and the map goes there. No name, no extra line.
    await edit()
    assert.equal(await el('[data-agent=edit]').count(),0,'the first look has nothing to compare')
    await edit('d')
    await shows('send')
    await at('d','edit').waitFor()
    assert.ok(await ring('d')>.9)
    assert.equal(await ring('a'),0)
    // The light tells how long ago it was, also on a block that is drawn again or changed again.
    const age=ms=>el('.graph-node[data-node-id=d]').evaluate((e,ms)=>{const [a]=document.getAnimations().filter(a=>a.animationName==='edited');if(ms)a.currentTime=ms;return a.effect.getComputedTiming().progress},ms)
    assert.ok(Math.abs(await age(30000)-.5)<.05)
    await edit('d')
    await until('a new light',async()=>await age()<.05)
    assert.equal(await el('#activity').isVisible(),false)
    await el('.graph-node[data-node-id=d] .lamp').hover()
    await until('tip',async()=>await el('#tip').textContent()==='예정 · 방금 코드가 바뀜')

    // One agent at work without a report: its face goes along, marked as a guess.
    await page.evaluate(async()=>{add(find(1));await new Promise(done=>setTimeout(done,50));select(1)})
    await say(1,'Claude','running')
    await reads('an agent without a report',['단계 미보고','블록 d'])
    await edit('b')
    await shows('move')
    await at('b','running').waitFor()
    await reads('the guess',['블록 b 추정','블록 d'])
    assert.equal(await el('#activity button').first().getAttribute('data-tip'),'Claude n1 · 작업 중 · 블록 b · 보고 없음, 바뀐 코드로 추정')
    assert.equal(await at('b','edit').count(),0,'a face instead of the pencil')
    // The same block again keeps the elements, so a click on them is not lost.
    await el('.graph-node[data-node-id=b]').evaluate(e=>{e.dataset.kept=''})
    await edit('b')
    await page.waitForTimeout(150)
    assert.equal(await el('.graph-node[data-kept]').count(),1)
    // Two blocks of one file: it stays where it is.
    await edit('a','b')
    await at('a','edit').waitFor()
    assert.equal(await at('b','running').count(),1)

    // Two at work: the code changed, but nobody can tell whose it was. One that just stopped counts, too.
    await say(2,'Codex','running')
    await edit('c')
    await at('c','edit').waitFor()
    await reads('no new name',['블록 b 추정','단계 미보고','블록 c 외 2'])
    await say(2,'Codex','done')
    await edit('c')
    await page.waitForTimeout(150)
    assert.equal(await at('b','running').count(),1,'Codex may have done it just before it stopped')
    await edit('c')
    await at('c','running').waitFor()

    // A report comes before a guess, and changes elsewhere do not move that face.
    await say(1,'Claude','running','a')
    await at('a','running').waitFor()
    await edit('d')
    await shows('send')
    await at('d','edit').waitFor()
    assert.equal(await at('a','running').count(),1)
    // A new link is not a change of code.
    await page.evaluate(()=>relink('e'))
    await page.waitForTimeout(150)
    assert.equal(await at('e','edit').count(),0)
    // The end of the work ends the guess, the next work starts without one.
    await say(1,'Claude','running')
    await edit('d')
    await at('d','running').waitFor()
    await say(1,'Claude','done')
    await say(1,'Claude','running')
    await until('a new start',async()=>(await chips())[0]==='단계 미보고')

    // After a minute nothing is left. After a break in looking nothing is claimed.
    await page.evaluate(()=>{skew=61000;for(const fn of late)fn();edit('e')})
    await until('the end of the light',async()=>await el('[data-agent=edit]').count()===0)
    await page.waitForTimeout(150)
    assert.equal(await at('e','edit').count(),0)
    await edit('e')
    await at('e','running').waitFor()
    assert.deepEqual(errors,[])
    console.log('PASS changed code, guess, two agents, report first, new link, end of work, one minute')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
