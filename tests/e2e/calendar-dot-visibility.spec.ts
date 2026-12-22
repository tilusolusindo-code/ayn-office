import {expect,test} from '@playwright/test'
import {startExecutiveFixture} from '../support/executive-fixture'

test('Agenda bulanan tidak mengecat tanggal tanpa agenda aktif dalam dua tema',async({page})=>{
  const harness=await startExecutiveFixture()
  const token=await harness.assertion('ui-owner')
  await page.route('**/api/v1/**',async route=>{
    const req=route.request()
    const headers=new Headers(await req.allHeaders())
    headers.set('Cf-Access-Jwt-Assertion',token)
    const body=req.postDataBuffer()
    const response=await harness.app.request(req.url(),{method:req.method(),headers,body:body?new Uint8Array(body):undefined},harness.bindings)
    await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
  })
  try {
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.evaluate(()=>{location.hash='agenda-title'})
  await page.getByRole('button',{name:'Bulan',exact:true}).click()
  const month=page.getByLabel('Kalender bulanan')
  const empty=month.locator('button[data-in-period=true] i[data-agenda=false]').first()
  await expect(empty).toBeAttached()
  const active=month.locator('button[data-in-period=true] i[data-agenda=true]').first()
  await expect(active).toBeVisible()
  for (const mode of ['light','dark'] as const){
    await page.emulateMedia({colorScheme:mode})
    await expect(page.locator('html')).toHaveAttribute('data-theme',mode)
    await expect(empty).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
    await expect(active).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)')
  }
  } finally { await harness.runtime.dispose() }
})
