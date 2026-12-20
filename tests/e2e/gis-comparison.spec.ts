import { expect,test } from '@playwright/test'
import { startExecutiveFixture } from '../support/executive-fixture'
import {dateInput,shiftDay} from '../../apps/office/src/agenda-period'

test('GIS memisahkan sumber pada peta dan membandingkan versi batas dengan fixture lokal',async({page},info)=>{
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
    await detail.getByRole('button',{name:'Tutup panel'}).click()

    if(info.project.name==='mobile') {
      await page.setViewportSize({width:320,height:720})
      await page.emulateMedia({colorScheme:'dark'})
    }
    await page.getByRole('button',{name:'Filter peta',exact:true}).click()
    const filters=page.getByRole('dialog',{name:'Filter peta'})
    const today=dateInput(new Date())
    const last=filters.getByLabel('Tanggal akhir (WIB)')
    await last.fill(shiftDay(today,-1))
    await filters.getByRole('button',{name:'Terapkan rentang'}).click()
    await expect(filters.getByRole('alert')).toContainText('paling lama 32 hari')
    await expect(last).toHaveAccessibleDescription(/termasuk tanggal akhir/)
    await last.fill(shiftDay(today,1))
    const apply=filters.getByRole('button',{name:'Terapkan rentang'})
    await apply.click()
    await expect(apply).toBeFocused()
    await filters.getByRole('combobox',{name:'Wilayah sintetis'}).selectOption('north')
    await filters.getByRole('button',{name:'Tutup panel'}).click()
    await expect(table.getByRole('row',{name:/Wilayah Utara/}).getByRole('cell')).toHaveText(['1','4','2'])
    await expect(table.getByRole('row',{name:/Wilayah Selatan/})).toHaveCount(0)
    await expect(table).toHaveAccessibleName(new RegExp(today+'–'+shiftDay(today,1)))

    await page.getByRole('button',{name:'Bandingkan versi batas sintetis'}).click()
    const replay=page.getByRole('region',{name:'Perbandingan versi batas sintetis'})
    await expect(replay.getByRole('status')).toContainText('2026 WIB · V1 → V2 · 1 pindah wilayah, 1 kehilangan padanan')
    await expect(replay.getByText('Wilayah ditambah · Timur')).toBeVisible()
    await expect(replay.getByText(/Di garis batas 1/)).toBeVisible()
    await replay.getByRole('button',{name:'Tukar urutan versi'}).click()
    await expect(replay.getByRole('status')).toContainText('V2 → V1 · 1 pindah wilayah, 0 kehilangan padanan, 1 mendapat padanan')
    await expect(replay.getByText('Wilayah dihapus · Timur')).toBeVisible()
    await replay.getByLabel('Tahun simulasi').selectOption('2027')
    await expect(replay.getByText('0 dari 1 kegiatan terpetakan')).toHaveCount(2)
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
  } finally {await harness.runtime.dispose()}
})
