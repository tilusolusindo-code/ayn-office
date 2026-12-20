import {expect,test} from '@playwright/test'
import {startExecutiveFixture} from '../support/executive-fixture'

test('tugas menampung editor tenggat dan menyelaraskan ikon pada layar sempit',async({page})=>{
  const fixture=await startExecutiveFixture()
  try {
    const token=await fixture.assertion('ui-owner')
    await page.route('**/api/v1/**',async route=>{
      const req=route.request()
      const body=req.postDataBuffer()
      const headers=new Headers(await req.allHeaders())
      headers.set('Cf-Access-Jwt-Assertion',token)
      const response=await fixture.app.request(req.url(),{method:req.method(),headers,body:body?new Uint8Array(body):undefined},fixture.bindings)
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
    })
    await page.setViewportSize({width:320,height:700})
    await page.goto('/#team-office-title')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    const panel=page.getByRole('region',{name:'Tugas',exact:true})
    await expect(panel.locator('.task-row-due').first()).toContainText(/\d{2}[.:]\d{2} WIB/)
    for (const name of ['Tugas baru','Perbarui tugas']) {
      const button=panel.getByRole('button',{name,exact:true})
      await expect(button).toBeVisible()
      const bounds=await button.boundingBox()
      const icon=await button.locator('svg').boundingBox()
      const label=await button.locator('span').boundingBox()
      expect(bounds?.height).toBeGreaterThanOrEqual(44)
      expect(icon?.width).toBe(16)
      expect(Math.abs((icon!.y+icon!.height/2)-(label!.y+label!.height/2))).toBeLessThanOrEqual(2)
    }
    await panel.getByRole('button',{name:'Tugas baru',exact:true}).click()
    const sheet=page.getByRole('dialog',{name:'Tugas baru',exact:true})
    const input=sheet.getByLabel('Tenggat (waktu perangkat)')
    const frame=sheet.locator('.task-deadline-field')
    await expect(input).toBeVisible()
    const expected=await page.evaluate(()=>{
      const date=new Date(Date.now()+3_600_000)
      return new Date(+date-date.getTimezoneOffset()*60_000).toISOString().slice(0,16)
    })
    await input.fill(expected)
    await expect(input).toHaveValue(expected)
    for (const width of [320,375,430]) {
      await page.setViewportSize({width,height:700})
      const inputBox=await input.boundingBox()
      const frameBox=await frame.boundingBox()
      expect(inputBox?.height).toBeGreaterThanOrEqual(44)
      expect(inputBox!.x+inputBox!.width).toBeLessThanOrEqual(frameBox!.x+frameBox!.width+.5)
      expect(await sheet.evaluate(element=>element.scrollWidth<=element.clientWidth+1)).toBe(true)
    }
  } finally {await fixture.runtime.dispose()}
})
