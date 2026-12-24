// Right after a cold start or a new size the browser still gives the pointer over the design map to the page around it. Wait until the map gets it.
module.exports=async function ready(page,frame){
  await frame.locator('body').evaluate(()=>{delete document.body.dataset.ready;addEventListener('pointermove',()=>document.body.dataset.ready='',{once:true})})
  const box=await page.locator('iframe.plan').boundingBox()
  for(let i=0;!await frame.locator('body[data-ready]').count();i++){
    if(i>99)throw Error('the design map gets no pointer')
    await page.mouse.move(box.x+box.width/2+i%9,box.y+box.height-9)
    await page.waitForTimeout(20)
  }
}
