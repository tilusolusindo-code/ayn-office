import {expect,test as base} from '@playwright/test'
import {startExecutiveFixture} from '../support/executive-fixture'

const test=base.extend<{isolated: Awaited<ReturnType<typeof startExecutiveFixture>>}>({
  isolated:[async({page},use)=>{
    const h=await startExecutiveFixture()
    const assertion=await h.assertion('ui-owner')
    try{
      await page.route('**/api/v1/**',async route=>{
        const req=route.request(),headers=new Headers(await req.allHeaders()),body=req.postDataBuffer()
        headers.set('Cf-Access-Jwt-Assertion',assertion)
        const response=await h.app.request(req.url(),{method:req.method(),headers,body:body?new Uint8Array(body):undefined},h.bindings)
        await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
      })
      await use(h)
    } finally {await h.runtime.dispose()}
  },{auto:true}],
})

test('Persetujuan memakai keputusan yang diizinkan dan memperbarui indikator antrean',async({page})=>{
  await page.goto('/#approval-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const approvals=page.getByRole('region',{name:'Persetujuan administratif'})
  const review=approvals.getByRole('listitem').filter({hasText:'Penyesuaian jadwal koordinasi'})
  await expect(review).toContainText('Menunggu keputusan')
  await expect(approvals.getByText('1 perlu keputusan Anda',{exact:true})).toBeVisible()
  await expect(approvals.getByRole('combobox',{name:'Keputusan',exact:true})).toHaveCount(0)
  await review.getByRole('button',{name:'Tinjau pengajuan'}).click()
  const detail=page.getByRole('dialog',{name:'Penyesuaian jadwal koordinasi'})
  await detail.getByRole('combobox',{name:'Keputusan',exact:true}).selectOption('approve')
  await detail.getByLabel('Catatan keputusan (opsional)').fill('Disetujui untuk fixture UI.')
  await detail.getByRole('button',{name:'Simpan keputusan'}).click()
  await expect(detail).toHaveCount(0)
  await expect(review).toContainText('Disetujui · Pengajuan masuk')
  await approvals.getByRole('button',{name:'Menunggu',exact:true}).click()
  await expect(review).toHaveCount(0)
  await approvals.getByRole('button',{name:'Riwayat',exact:true}).click()
  await approvals.getByRole('combobox',{name:'Filter riwayat persetujuan'}).selectOption('approved')
  await expect(review).toContainText('Disetujui · Pengajuan masuk')
})


test('Tugas dan Persetujuan muat di 320px dengan email dan judul panjang',async({page,isolated})=>{
  const email='alamat.penanggung.jawab.tim.sintetis.untuk.pemeriksaan@contoh-kantor-pengujian.example.invalid'
  const title='Judul'+ 'SangatPanjang'.repeat(10)
  await isolated.database.batch([
    isolated.database.prepare("UPDATE identities SET email=? WHERE subject='ui-pa'").bind(email),
    isolated.database.prepare("UPDATE team_tasks SET title=? WHERE title='Tinjau konsep jadwal kunjungan'").bind(title),
    isolated.database.prepare("UPDATE approval_requests SET title=? WHERE title='Penyesuaian jadwal koordinasi'").bind(title),
  ])
  await page.setViewportSize({width:320,height:760})
  await page.goto('/#team-office-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const tasks=page.getByRole('region',{name:'Tugas',exact:true})
  const search=tasks.getByRole('searchbox',{name:'Cari tugas'})
  const filter=tasks.getByRole('button',{name:'Filter',exact:true})
  await expect(tasks.getByRole('button',{name:'Tugas baru',exact:true})).toBeVisible()
  await expect(tasks.getByRole('button',{name:'Anggota',exact:true})).toBeVisible()
  const [searchBox,filterBox]=await Promise.all([search.boundingBox(),filter.boundingBox()])
  expect(Math.abs(searchBox!.y-filterBox!.y)).toBeLessThan(8)
  await expect(tasks.getByRole('button',{name:'Perbarui tugas',exact:true}).locator('svg path')).toHaveCount(1)

  const task=tasks.getByRole('button',{name:new RegExp(title)})
  await expect(task.getByText(email,{exact:true})).toBeVisible()
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await task.click()
  let sheet=page.getByRole('dialog',{name:title})
  await expect(sheet.getByText(email,{exact:true})).toBeVisible()
  await expect.poll(()=>sheet.evaluate(element=>element.scrollWidth-element.clientWidth)).toBeLessThanOrEqual(1)
  await sheet.getByRole('button',{name:'Tutup panel'}).click()
  await page.evaluate(()=>{location.hash='approval-title'})
  const review=page.getByRole('listitem').filter({hasText:title})
  await expect(review).toBeVisible()
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await review.getByRole('button',{name:'Tinjau pengajuan'}).click()
  sheet=page.getByRole('dialog',{name:title})
  await expect(sheet.getByText(email,{exact:true})).toBeVisible()
  await expect.poll(()=>sheet.evaluate(element=>element.scrollWidth-element.clientWidth)).toBeLessThanOrEqual(1)
})
