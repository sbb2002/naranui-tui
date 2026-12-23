module.exports=async function settings(page,selector){
  if(!await page.locator('header details[open]').count())await page.click('header summary')
  await page.click(selector)
  if(await page.locator('header details[open]').count())await page.click('header summary')
}
