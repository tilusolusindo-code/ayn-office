import {expect,test as base} from '@playwright/test'
import {startExecutiveFixture} from '../support/executive-fixture'

const test=base.extend<{isolated: void}>({
  isolated:[async({page},use,info)=>{
    const h=await startExecutiveFixture()
    const assertion=await h.assertion(info.title.includes('status kosong')?'ui-empty-owner':'ui-owner')
    try{
      await page.route('**/api/v1/**',async route=>{
        const req=route.request(),headers=new Headers(await req.allHeaders()),body=req.postDataBuffer()
        headers.set('Cf-Access-Jwt-Assertion',assertion)
        const response=await h.app.request(req.url(),{method:req.method(),headers,body:body?new Uint8Array(body):undefined},h.bindings)
        await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
      })
      await use(undefined)
    } finally {await h.runtime.dispose()}
  },{auto:true}],
})

test('Beranda menampilkan dua ringkasan prioritas',async({page},info)=>{
  await page.setViewportSize(info.project.name==='mobile'?{width:390,height:844}:{width:1440,height:1000})
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Ringkasan kantor'})).toBeVisible()
  const priority=page.getByRole('region',{name:'Prioritas hari ini'})
  await expect(priority.getByRole('link')).toHaveCount(2)
  await expect(priority.getByRole('link',{name:/Perlu keputusan/}).getByText('1',{exact:true})).toBeVisible()
  await expect(priority.getByRole('link',{name:/Tenggat hari ini atau lewat/}).getByText(/^2\+?$/)).toBeVisible()
  await expect(page.getByRole('region',{name:'Tugas prioritas'}).getByText(/Terlambat/).first()).toBeVisible()
  for (const scheme of ['light','dark'] as const) {
    await page.emulateMedia({colorScheme:scheme})
    await expect(page.locator('html')).toHaveAttribute('data-theme',scheme)
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true)
    await page.screenshot({path:info.outputPath('beranda-'+scheme+'.png'),animations:'disabled'})
  }
})

test('Beranda mempertahankan status kosong dan dapat mencoba lagi setelah API gagal',async({page})=>{
  await page.goto('/empty')
  let first=true
  await page.route('**/api/v1/approvals/**',async route=>{
    if (first&&route.request().method()==='GET') {first=false;await route.fulfill({status:503,body:'Unavailable'});return}
    await route.fallback()
  })
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const decisions=page.getByRole('region',{name:'Perlu keputusan',exact:true})
  await expect(decisions.getByText('Data belum dapat dimuat.',{exact:false})).toBeVisible()
  await decisions.getByRole('button',{name:'Coba lagi'}).click()
  await expect(decisions.getByText('Tidak ada keputusan yang menunggu Anda.')).toBeVisible()
  await expect(page.getByRole('region',{name:'Jadwal hari ini'}).getByText('Tidak ada agenda aktif hari ini.')).toBeVisible()
})

test('Persetujuan memakai keputusan yang diizinkan dan memperbarui indikator antrean',async({page})=>{
  await page.goto('/#approval-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const approvals=page.getByRole('region',{name:'Persetujuan administratif'})
  const review=approvals.getByRole('listitem').filter({hasText:'Penyesuaian jadwal koordinasi'})
  await expect(review).toContainText('Menunggu keputusan')
  await expect(approvals.getByText('1 perlu Anda tinjau pada halaman ini.')).toBeVisible()
  await expect(approvals.getByRole('combobox',{name:'Keputusan',exact:true})).toHaveCount(0)
  await review.getByRole('button',{name:'Tinjau pengajuan'}).click()
  const detail=page.getByRole('dialog',{name:'Penyesuaian jadwal koordinasi'})
  await detail.getByRole('combobox',{name:'Keputusan',exact:true}).selectOption('approve')
  await detail.getByLabel('Catatan keputusan (opsional)').fill('Disetujui untuk fixture UI.')
  await detail.getByRole('button',{name:'Simpan keputusan'}).click()
  await expect(detail).toHaveCount(0)
  await expect(review).toContainText('Disetujui · Pengajuan masuk')
})
