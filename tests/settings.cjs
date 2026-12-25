// Presses a button of the header, or one in the settings: opens them, presses it and closes them again.
module.exports=async(page,selector)=>{
  if(!await page.locator('header details '+selector).count())return page.click(selector)
  if(!await page.locator('header details[open]').count())await page.click('header summary')
  await page.click(selector)
  if(await page.locator('header details[open]').count())await page.click('header summary')
  await page.waitForFunction(()=>!document.querySelector('header details').contains(document.activeElement))
}
