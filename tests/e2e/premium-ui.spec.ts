import {expect,test} from '@playwright/test'
import type {Page} from '@playwright/test'
import {startExecutiveFixture} from '../support/executive-fixture'

async function setup(page:Page,empty=false) {
  const harness=await startExecutiveFixture()
  const token=await harness.assertion(empty?'ui-empty-owner':'ui-owner')
  await page.route('**/api/v1/**',async route=>{
    const req=route.request()
    const headers=new Headers(await req.allHeaders())
    headers.set('Cf-Access-Jwt-Assertion',token)
    const body=req.postDataBuffer()
    const response=await harness.app.request(req.url(),{method:req.method(),headers,body:body?new Uint8Array(body):undefined},harness.bindings)
    await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
  })
  return harness
}
const screens=[
  ['beranda','','Ringkasan hari ini','Rapat koordinasi pimpinan'],
  ['agenda','agenda-title','Agenda pimpinan','Rapat koordinasi pimpinan'],
  ['tugas','team-office-title','Tugas','Tinjau konsep jadwal kunjungan'],
] as const

test('merender slice eksekutif dalam dua tema dan lima viewport',async({page},info)=>{
  test.setTimeout(110_000)
  const harness=await setup(page)
  const viewport=info.project.name==='mobile'?{width:390,height:844}:{width:1440,height:1000}
  try {
    await page.setViewportSize(viewport)
    await page.goto('/')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    for (const scheme of ['light','dark'] as const) {
      await page.emulateMedia({colorScheme:scheme})
      await expect(page.locator('html')).toHaveAttribute('data-theme',scheme)
      for (const [id,hash,title,content] of screens) {
        await page.evaluate(hash=>{window.location.hash=hash},hash)
        await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible()
        await expect(page.getByText(content,{exact:true}).filter({visible:true}).first()).toBeVisible()
        if (id==='beranda') {
          await expect(page.getByText('Penyesuaian jadwal koordinasi',{exact:true})).toBeVisible()
          await expect(page.getByText('Koordinasi wilayah Utara')).toBeVisible()
        }
        if (id==='agenda') {
          await page.getByRole('button',{name:'Bulan',exact:true}).click()
          await expect(page.getByLabel('Kalender bulanan')).toBeVisible()
          await expect(page.getByRole('region',{name:'Timeline agenda'}).getByText(content,{exact:true})).toBeVisible()
        }
        if (id==='tugas') {
          await expect(page.getByRole('heading',{name:/Terlambat/})).toBeVisible()
          await expect(page.getByRole('heading',{name:/Selesai/})).toBeVisible()
          await expect(page.getByRole('button',{name:'Halaman tugas berikutnya'})).toBeVisible()
          await expect(page.getByText('Checklist ·', {exact:false})).toHaveCount(0)
        }
        await page.mouse.move(1,1)
        await page.evaluate(()=>window.scrollTo(0,0))
        await page.screenshot({path:info.outputPath(scheme+'-'+id+'.png'),animations:'disabled'})
        for (const width of [360,390,430,768,1440]) {
          await page.setViewportSize({width,height:844})
          expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),id+' '+scheme+' '+width).toBe(true)
          if (id==='agenda') {
            const day=await page.locator('.calendar-day').first().boundingBox()
            expect(day?.height).toBeGreaterThanOrEqual(44)
            expect(day?.width,scheme+" "+width+"px calendar target").toBeGreaterThanOrEqual(44)
          }
        }
        await page.setViewportSize(viewport)
        if (id==='tugas') {
          const task=page.getByRole('button',{name:/Tinjau konsep jadwal kunjungan/})
          await task.click()
          const detail=page.getByRole(viewport.width>1000?'complementary':'dialog',{name:'Tinjau konsep jadwal kunjungan'})
          await expect(detail).toBeVisible()
          await expect(detail.getByText('Penanggung jawab')).toBeVisible()
          await page.screenshot({path:info.outputPath(scheme+'-detail-tugas.png'),animations:'disabled'})
          await detail.getByRole('button',{name:'Tutup panel'}).click()
          await expect(task).toBeFocused()
        }
      }
    }
  } finally {await harness.runtime.dispose()}
})

test('menampilkan keadaan kosong pada workspace sintetis',async({page},info)=>{
  const harness=await setup(page,true)
  try {
    await page.goto('/')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    await expect(page.getByText('Tidak ada agenda aktif hari ini.')).toBeVisible()
    await page.screenshot({path:info.outputPath('empty-beranda.png'),animations:'disabled'})
    await page.evaluate(()=>{window.location.hash='agenda-title'})
    await expect(page.getByText('Belum ada agenda pada tanggal ini.')).toBeVisible()
    await page.evaluate(()=>{window.location.hash='team-office-title'})
    await expect(page.getByText('Belum ada tugas pada mandat ini.')).toBeVisible()
  } finally {await harness.runtime.dispose()}
})
