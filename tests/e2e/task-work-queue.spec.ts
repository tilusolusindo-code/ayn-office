import {expect,test} from '@playwright/test'
import {startExecutiveFixture} from '../support/executive-fixture'

test('Tugas menghitung daftar terfilter dan membatasi antrean pada aksi dari API',async({page})=>{
  const fixture=await startExecutiveFixture()
  try {
    await fixture.database.prepare("UPDATE team_tasks SET status='submitted',version=version+1 WHERE title='Tinjau konsep jadwal kunjungan'").run()
    const token=await fixture.assertion('ui-owner')
    await page.route('**/api/v1/**',async route=>{
      const req=route.request()
      const body=req.postDataBuffer()
      const headers=new Headers(await req.allHeaders())
      headers.set('Cf-Access-Jwt-Assertion',token)
      const response=await fixture.app.request(req.url(),{method:req.method(),headers,body:body?new Uint8Array(body):undefined},fixture.bindings)
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
    })
    await page.goto('/#team-office-title')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    const module=page.getByRole('region',{name:'Tugas',exact:true})
    const visibleTask=module.getByRole('button',{name:/Tinjau konsep jadwal kunjungan/})
    await expect(visibleTask).toBeVisible()
    const counts=module.locator('.queue-counts')
    await expect(counts).toContainText('terlambat')

    await module.getByRole('searchbox',{name:'Cari tugas'}).fill('Verifikasi daftar peserta')
    await expect(counts).toContainText('0 aktif')
    await expect(counts).not.toContainText('terlambat')
    await expect(module.getByRole('heading',{name:'Selesai 1'})).toBeVisible()

    await module.getByRole('searchbox',{name:'Cari tugas'}).fill('')
    await module.getByRole('button',{name:'Tugas saya',exact:true}).click()
    await expect(counts).toContainText('0 aktif')
    await expect(module.getByText('Tidak ada tugas yang cocok.',{exact:true})).toBeVisible()
    await module.getByRole('button',{name:'Semua',exact:true}).click()
    await module.getByRole('button',{name:'Filter',exact:true}).click()
    const filter=page.getByRole('dialog',{name:'Filter tugas'})
    await filter.getByRole('checkbox',{name:'Perlu tindakan saya'}).check()
    await filter.getByRole('button',{name:'Tampilkan tugas'}).click()
    await expect(counts).toContainText('1 aktif')
    await expect(visibleTask).toContainText('Tinjau pengajuan tugas')
    await expect(module.getByRole('button',{name:/Konfirmasi lokasi rapat koordinasi/})).toHaveCount(0)
    await visibleTask.click()
    await expect(page.getByRole('button',{name:'Setujui tugas'})).toBeVisible()
  } finally {
    await fixture.runtime.dispose()
  }
})
