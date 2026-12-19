import {expect,test} from '@playwright/test'

test('Beranda membedakan urgensi, memulihkan kegagalan, dan tidak menampilkan nol palsu',async({page},info)=>{
  await page.setViewportSize(info.project.name==='mobile'?{width:390,height:844}:{width:1440,height:1000})
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Ringkasan kantor'})).toBeVisible()
  const priority=page.getByRole('region',{name:'Prioritas hari ini'})
  const overdue=priority.getByRole('link',{name:/Terlambat/})
  await expect(overdue.getByText(/^[1-9]\d*\+?$/)).toBeVisible()
  await expect(overdue).toHaveAttribute('data-tone','danger')
  await expect(priority.getByText('Perlu keputusan Anda')).toBeVisible()
  await expect(page.getByRole('region',{name:'Tugas prioritas'}).getByText('Terlambat',{exact:true}).first()).toBeVisible()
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
    await route.continue()
  })
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const decisions=page.getByRole('region',{name:'Perlu keputusan',exact:true})
  await expect(decisions.getByRole('alert')).toContainText('belum dapat memuat')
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
  await review.getByRole('combobox',{name:'Keputusan',exact:true}).selectOption('approve')
  await review.getByLabel('Catatan keputusan (opsional)').fill('Disetujui untuk fixture UI.')
  await review.getByRole('button',{name:'Simpan keputusan'}).click()
  await expect(review).toContainText('Disetujui · Pengajuan masuk')
})
