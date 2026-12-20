import {expect,test as base} from '@playwright/test'
import {startExecutiveFixture} from '../support/executive-fixture'

const test=base.extend<{isolated: void}>({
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
      await use(undefined)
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
