import {expect,test} from '../support/office-test'

test('Notifikasi keeps a consistent WIB timestamp position for short and long labels', async ({page}) => {
  const stamp='2026-12-20T17:05:00.000Z'
  await page.route('**/api/v1/access/notifications',route=>route.fulfill({json:{entries:[
    {id:'1'.repeat(32),kind:'granted',scope:null,createdAt:stamp,readAt:null},
    {id:'2'.repeat(32),kind:'approval_requested',scope:null,createdAt:stamp,readAt:stamp},
  ],next:null}}))
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.evaluate(()=>{location.hash='access-notifications-title'})
  const inbox=page.getByRole('region',{name:'Notifikasi'})
  const items=inbox.locator('li.desk-inbox-row')
  await expect(items).toHaveCount(2)
  for(const item of await items.all()){
    const title=item.getByRole('heading')
    const time=item.locator('header time')
    await expect(time).toHaveAttribute('datetime',stamp)
    await expect(time).toContainText(/21 Des 2026.*00[.:]05 WIB/)
    const titleBox=await title.boundingBox()
    const timeBox=await time.boundingBox()
    expect(titleBox).not.toBeNull()
    expect(timeBox).not.toBeNull()
    expect(Math.abs(timeBox!.x-titleBox!.x)).toBeLessThan(1)
    expect(timeBox!.y).toBeGreaterThanOrEqual(titleBox!.y+titleBox!.height)
  }
})

test('PORA programs and events use the same refresh icon as the inbox', async ({page})=>{
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.evaluate(()=>{location.hash='access-notifications-title'})
  const inboxIcon=page.getByRole('button',{name:'Perbarui notifikasi'}).locator('svg path')
  await expect(inboxIcon).toBeVisible()
  const glyph=(await inboxIcon.getAttribute('d'))!
  await page.evaluate(()=>{location.hash='pora-title'})
  const program=page.getByRole('button',{name:'Perbarui program'})
  if (!await program.isVisible()) await page.getByRole('button',{name:'Program',exact:true}).click()
  await expect(program.locator('svg path')).toHaveAttribute('d',glyph)
  await page.getByRole('button',{name:'Event',exact:true}).click()
  await expect(page.getByRole('button',{name:'Perbarui event'}).locator('svg path')).toHaveAttribute('d',glyph)
})

test('Peta switches office data layers and keeps local area/list controls',async({page})=>{
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.evaluate(()=>{location.hash='gis-title'})
  await page.getByRole('button',{name:'Filter peta'}).click()
  const filters=page.getByRole('dialog',{name:'Filter peta'})
  const source=filters.getByLabel('Sumber kegiatan')
  await expect(source).toHaveValue('pora')
  await expect(page.getByText(/kegiatan PORA pada halaman ini/)).toBeVisible()
  await source.selectOption('agenda')
  await expect(page.getByText(/agenda kantor aktif berlokasi di halaman ini/)).toBeVisible()
  await expect(filters.getByLabel('Tanggal mulai (WIB)')).not.toHaveValue('')
  await expect(filters.getByLabel('Tanggal akhir (WIB)')).not.toHaveValue('')
  await source.selectOption('pora')
  await expect(page.getByText(/kegiatan PORA pada halaman ini/)).toBeVisible()
  await filters.getByRole('button',{name:'Tutup panel'}).click()
  await page.getByRole('button',{name:/Daftar lokasi/}).click()
  await expect(page.getByRole('dialog',{name:'Daftar lokasi'})).toBeVisible()
})

test('Laporan shows authorized sources without mounting report on Beranda',async({page})=>{
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Ringkasan hari ini'})).toBeVisible()
  await expect(page.getByRole('heading',{name:'Buku kas organisasi'})).toHaveCount(0)
  await page.evaluate(()=>{location.hash='executive-report-title'})
  const report=page.getByRole('region',{name:'Laporan eksekutif'})
  await expect(report.getByText('Agenda aktif',{exact:true})).toBeVisible()
  await expect(report.getByText('Dapat Anda putuskan',{exact:true})).toBeVisible()
  await expect(report.getByText('Saldo yang tercatat',{exact:true})).toBeVisible()
  await expect(report.getByRole('link',{name:'Sumber: Tugas'})).toHaveAttribute('href','#team-office-title')
})

