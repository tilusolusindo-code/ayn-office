import { expect,test } from '@playwright/test'
import { startExecutiveFixture } from '../support/executive-fixture'

test('perbandingan GIS menunjukkan cakupan halaman dan memisahkan sumber di detail lokasi',async({page})=>{
  const harness=await startExecutiveFixture()
  const assertion=await harness.assertion('ui-owner')
  try {
    await page.route('**/api/v1/**',async route=>{
      const request=route.request()
      const headers=new Headers(await request.allHeaders())
      headers.set('Cf-Access-Jwt-Assertion',assertion)
      const body=request.postDataBuffer()
      const response=await harness.app.request(request.url(),{method:request.method(),headers,body:body?new Uint8Array(body):undefined},harness.bindings)
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
    })
    await page.goto('/#gis-title')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    await page.getByRole('button',{name:'Bandingkan PORA dan Agenda kantor'}).click()
    const table=page.getByRole('table',{name:/Cakupan per wilayah sintetis/})
    await expect(table.getByRole('row',{name:/Wilayah Utara/}).getByRole('cell')).toHaveText(['1','3','2'])
    await page.getByRole('button',{name:'Buka lokasi Balai Kegiatan Utara'}).click()
    const detail=page.getByRole('dialog',{name:'Balai Kegiatan Utara'})
    await expect(detail.getByText(/PORA · Koordinasi wilayah Utara/)).toBeVisible()
    await expect(detail.getByText(/Agenda kantor · Rapat koordinasi pimpinan/)).toBeVisible()
    await expect(detail.getByText(/Catatan simulasi/)).toHaveCount(0)
  } finally {await harness.runtime.dispose()}
})
