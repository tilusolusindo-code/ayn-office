import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { startAccessHarness, testEmail } from '../support/access'

test('pimpinan dan PA mengelola kepanitiaan serta mengesahkan LPJ', async ({ page, browser }) => {
  test.setTimeout(60_000)
  const harness = await startAccessHarness()
  try {
    await harness.database.batch([
      harness.database.prepare("INSERT INTO workspaces VALUES ('pora-e2e','PORA sintetis')"),
      harness.database.prepare("INSERT INTO identities VALUES ('pora-e2e-owner',?,unixepoch())").bind(testEmail('pora-e2e-owner')),
      harness.database.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
        VALUES ('pora-e2e-owner','pora-e2e-owner','pora-e2e','owner',NULL,unixepoch(),unixepoch()+7200)`),
    ])
    const authenticate = async (target: Page, subject: string) => {
      const jwt = await harness.assertion(subject)
      await target.route(/\/api\/v1\/(auth\/.*|pora\/.*)/, async (route) => {
        const incoming = route.request()
        const headers = new Headers(await incoming.allHeaders())
        headers.set('Cf-Access-Jwt-Assertion',jwt)
        const sent = incoming.postDataBuffer()
        const response = await harness.app.request(incoming.url(), { method:incoming.method(),headers,body:sent?new Uint8Array(sent):undefined },harness.bindings)
        await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
      })
    }
    await authenticate(page, 'pora-e2e-owner')
    await page.goto('/#pora-title')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    await page.getByRole('button',{name:'Buat program',exact:true}).click()
    await page.getByLabel('Nama program').fill('Program uji PORA')
    await page.getByLabel('Rincian program').fill('Rincian sintetis')
    await page.getByRole('button',{name:'Simpan program'}).click()
    const program = page.getByRole('listitem').filter({hasText:'Program uji PORA'})
    await expect(program).toBeVisible()
    const programSearch=page.getByRole('searchbox',{name:'Cari program pada halaman ini'})
    await programSearch.fill('tidak cocok')
    await expect(page.getByText('Tidak ada program yang cocok pada halaman ini.')).toBeVisible()
    await expect(program).toHaveCount(0)
    await programSearch.fill('UJI   pora')
    await expect(program).toBeVisible()
    await page.getByRole('button',{name:'Hapus pencarian program'}).click()
    await expect(programSearch).toBeFocused()
    await expect(programSearch).toHaveValue('')
    await program.getByRole('button',{name:'Lihat event program'}).click()
    await page.getByRole('button',{name:'Buat event',exact:true}).click()
    await page.getByLabel('Nama event').fill('Event uji PORA')
    await page.getByLabel('Mulai (waktu perangkat)').fill('2027-03-01T08:00')
    await page.getByLabel('Selesai (waktu perangkat)').fill('2027-03-01T09:00')
    await page.getByLabel('Lokasi',{exact:true}).fill('Lokasi uji sintetis')
    await page.getByRole('combobox',{name:'Lokasi peta sintetis'}).selectOption('balai-utara')
    await page.getByRole('button',{name:'Simpan event'}).click()
    await expect(page.getByRole('heading',{name:'Event uji PORA'})).toBeVisible()
    const eventSearch=page.getByRole('searchbox',{name:'Cari event pada halaman ini'})
    await eventSearch.fill('lokasi UJI')
    await expect(page.getByRole('heading',{name:'Event uji PORA'})).toBeVisible()
    await eventSearch.fill('tidak cocok')
    await expect(page.getByText('Tidak ada event yang cocok pada halaman ini.')).toBeVisible()
    await expect(page.getByRole('heading',{name:'Event uji PORA'})).toHaveCount(0)
    await page.getByRole('button',{name:'Hapus pencarian event'}).click()
    await expect(eventSearch).toBeFocused()
    await expect(page.getByRole('heading',{name:'Event uji PORA'})).toBeVisible()
    expect(await harness.database.prepare("SELECT count(*) AS n FROM access_events WHERE workspace_id='pora-e2e' AND name='Event uji PORA'").first('n')).toBe(1)
    const id = await harness.database.prepare("SELECT id FROM pora_events WHERE workspace_id='pora-e2e'").first<string>('id')
    await page.getByRole('button',{name:'Lihat peta lokasi'}).click()
    const miniMap = page.getByRole('region',{name:'Peta lokasi event'})
    await expect(miniMap.getByText('Balai Kegiatan Utara')).toBeVisible()
    await page.getByRole('dialog',{name:'Lokasi event'}).getByRole('button',{name:'Tutup panel'}).click()
    await page.getByRole('button',{name:'Buka peta administratif'}).click()
    const map = page.getByRole('region',{name:'Peta administratif sintetis'})
    const canvas=map.getByRole('region',{name:'Peta wilayah dan lokasi sintetis'})
    await expect(canvas).toHaveAttribute('data-map-state',/ready|fallback/, { timeout: 10_000 })
    if(await canvas.getAttribute('data-map-state')==='fallback') {
      await expect(canvas.locator('[data-map-region]')).toHaveCount(2)
      await expect(canvas.getByRole('button',{name:'Buka lokasi Balai Kegiatan Utara'})).toBeVisible()
    }
    await map.getByRole('combobox',{name:'Status kegiatan'}).selectOption('active')
    await expect(map.getByText('Tidak ada lokasi pada filter ini.')).toBeVisible()
    await map.getByRole('combobox',{name:'Status kegiatan'}).selectOption('planned')
    await expect(map.getByText('Balai Kegiatan Utara')).toBeVisible()
    await map.getByRole('combobox',{name:'Status kegiatan'}).selectOption('')
    await map.getByRole('combobox',{name:'Wilayah sintetis'}).selectOption('south')
    await expect(map.getByText('Taman Kegiatan Selatan')).toBeVisible()
    await expect(map.getByText('Balai Kegiatan Utara')).toHaveCount(0)
    await page.getByRole('dialog',{name:'Peta kegiatan PORA'}).getByRole('button',{name:'Tutup panel'}).click()
    await page.getByRole('button',{name:'Lihat kepanitiaan'}).click()
    const structure = page.getByRole('region',{name:'Struktur kepanitiaan'})
    await expect(structure.getByText('Belum ada panitia aktif pada cakupan ini.')).toBeVisible()
    await structure.getByRole('button',{name:'Tambah divisi'}).click()
    await structure.getByLabel('Nama divisi').fill('Divisi Acara')
    await structure.getByRole('button',{name:'Simpan divisi'}).click()
    await expect(structure.getByRole('button',{name:'Divisi Acara',exact:true})).toBeVisible()
    const division = await harness.database.prepare("SELECT id FROM access_divisions WHERE workspace_id='pora-e2e' AND event_id=?").bind(id).first<string>('id')
    await harness.database.batch([
      harness.database.prepare("INSERT INTO identities VALUES ('pora-e2e-pa',?,unixepoch()),('pora-e2e-chair',?,unixepoch()),('pora-e2e-team',?,unixepoch())")
        .bind(testEmail('pora-e2e-pa'),testEmail('pora-e2e-chair'),testEmail('pora-e2e-team')),
      harness.database.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,event_id,division_id,parent_id,starts_at,expires_at) VALUES
        ('pora-e2e-pa','pora-e2e-pa','pora-e2e','assistant',NULL,NULL,'pora-e2e-owner',unixepoch(),unixepoch()+6500),
        ('pora-e2e-chair','pora-e2e-chair','pora-e2e','event_lead',?,NULL,'pora-e2e-pa',unixepoch(),unixepoch()+5500),
        ('pora-e2e-team','pora-e2e-team','pora-e2e','division_lead',?,?,'pora-e2e-chair',unixepoch(),unixepoch()+4500)`)
        .bind(id,id,division),
    ])
    await structure.getByRole('button',{name:'Perbarui divisi'}).click()
    await structure.getByRole('button',{name:'Perbarui panitia'}).click()
    await expect(structure.getByText('Ketua pelaksana · Tingkat event')).toBeVisible()
    await structure.getByRole('button',{name:'Divisi Acara',exact:true}).click()
    await expect(structure.getByText('Ketua divisi · Divisi Acara')).toBeVisible()
    await expect(structure.getByText('Ketua pelaksana · Tingkat event')).toHaveCount(0)
    await structure.getByRole('button',{name:'Ubah nama Divisi Acara'}).click()
    await structure.getByRole('textbox',{name:'Nama divisi',exact:true}).fill('Divisi Program')
    await structure.getByRole('button',{name:'Simpan divisi'}).click()
    await expect(structure.getByText('Ketua divisi · Divisi Program')).toBeVisible()
    expect(await harness.database.prepare('SELECT count(*) AS n FROM pora_division_audit WHERE division_id=?').bind(division).first('n')).toBe(2)
    const assistant = await browser.newPage()
    const recipient = await browser.newPage()
    try {
      await authenticate(assistant, 'pora-e2e-pa')
      await authenticate(recipient, 'pora-e2e-receiver')
      await assistant.goto(new URL('/#pora-title', page.url()).href)
      await assistant.getByRole('button',{name:'Masuk',exact:true}).click()
      await assistant.getByRole('button',{name:'Event',exact:true}).click()
      await assistant.getByRole('button',{name:'Lihat kepanitiaan'}).click()
      const panel = assistant.getByRole('region',{name:'Struktur kepanitiaan'})
      await panel.getByRole('button',{name:'Undang ketua pelaksana'}).click()
      await panel.getByLabel('Email calon panitia').fill(testEmail('pora-e2e-receiver'))
      const localEnd = await assistant.evaluate(() => {
        const end = new Date(Date.now() + 30 * 60_000)
        return new Date(end.valueOf() - end.getTimezoneOffset() * 60_000).toISOString().slice(0,16)
      })
      await panel.getByLabel('Akhir mandat kepanitiaan (waktu perangkat)').fill(localEnd)
      await panel.getByRole('button',{name:'Buat undangan kepanitiaan'}).click()
      const link = panel.getByRole('textbox',{name:'Tautan undangan kepanitiaan'})
      await expect(link).toHaveValue(/#undangan=[a-f0-9]{64}$/)
      await recipient.goto(await link.inputValue())
      await recipient.getByRole('button',{name:'Terima undangan'}).click()
      await expect(recipient.getByRole('region',{name:'Ringkasan hari ini'}).getByText('PORA sintetis / Event uji PORA · Ketua pelaksana')).toBeVisible()
      await assistant.getByRole('button',{name:'Perbarui panitia'}).click()
      await expect(panel.getByText(testEmail('pora-e2e-receiver'))).toBeVisible()
      await page.getByRole('dialog',{name:'Kepanitiaan'}).getByRole('button',{name:'Tutup panel'}).click()
      const eventRow = page.getByRole('listitem').filter({has:page.getByRole('heading',{name:'Event uji PORA',exact:true})})
      await eventRow.getByRole('button',{name:'Ubah event'}).click()
      await eventRow.getByRole('combobox',{name:'Status',exact:true}).selectOption('active')
      await eventRow.getByRole('button',{name:'Simpan event'}).click()
      await expect(eventRow.getByText('Program uji PORA · Berjalan')).toBeVisible()
      await eventRow.getByRole('button',{name:'Ubah event'}).click()
      await eventRow.getByRole('combobox',{name:'Status',exact:true}).selectOption('completed')
      await eventRow.getByRole('checkbox',{name:/status akhir menutup akses/}).check()
      await eventRow.getByRole('button',{name:'Simpan event'}).click()
      await expect(page.getByText('Program uji PORA · Selesai')).toBeVisible()
      await page.getByRole('button',{name:'Lihat kepanitiaan'}).click()
      const history = page.getByRole('region',{name:'Riwayat kepanitiaan'})
      await expect(history.getByText(testEmail('pora-e2e-receiver'))).toBeVisible()
      await page.getByRole('dialog',{name:'Kepanitiaan'}).getByRole('button',{name:'Tutup panel'}).click()
      await recipient.reload()
      await expect(recipient.getByRole('button',{name:'Masuk',exact:true})).toBeVisible()
      await assistant.reload()
      await assistant.getByRole('button',{name:'Event',exact:true}).click()
      await assistant.getByRole('button',{name:'Buka LPJ'}).click()
      await assistant.getByLabel('Hasil kegiatan').fill('Hasil LPJ sintetis')
      await assistant.getByLabel('Evaluasi kegiatan').fill('Evaluasi LPJ sintetis')
      await assistant.getByRole('button',{name:'Simpan draf LPJ'}).click()
      await expect(assistant.getByText('Draf LPJ tersimpan.')).toBeVisible()
      const assistantReport = assistant.getByRole('region',{name:'Laporan pertanggungjawaban'})
      await assistantReport.getByRole('button',{name:'Buka lampiran arsip'}).click()
      await assistantReport.getByLabel(/File lampiran arsip/).setInputFiles({
        name:'kegiatan.txt',mimeType:'text/plain',buffer:Buffer.from('Bukti kegiatan sintetis'),
      })
      await assistantReport.getByRole('button',{name:'Unggah lampiran arsip'}).click()
      await expect(assistantReport.getByRole('button',{name:'Unduh kegiatan.txt'})).toBeVisible()
      await page.getByRole('button',{name:'Buka LPJ'}).click()
      await expect(page.getByText('Hasil LPJ sintetis')).toBeVisible()
      await harness.database.batch([
        harness.database.prepare(`INSERT INTO finance_budget_lines(workspace_id,id,event_id,label,quantity,unit_price_idr,
          submitted_by,updated_by,status,updated_at) VALUES
          ('pora-e2e','e2e-budget',?,'RAB sintetis',1,500000,'pora-e2e-owner','pora-e2e-owner','approved',unixepoch())`).bind(id),
        harness.database.prepare(`INSERT INTO finance_entries(workspace_id,id,event_id,direction,amount_idr,occurred_on,memo,
          submitted_by,updated_by,status,updated_at) VALUES
          ('pora-e2e','e2e-expense',?,'expense',300000,'2027-03-01','Biaya sintetis',
          'pora-e2e-owner','pora-e2e-owner','reconciled',unixepoch())`).bind(id),
      ])
      await page.getByRole('button',{name:'Sahkan LPJ',exact:true}).click()
      await page.getByRole('button',{name:'Ya, sahkan LPJ'}).click()
      await expect(page.getByText('Disahkan · Versi 2')).toBeVisible()
      const finance = page.getByRole('region',{name:'Realisasi keuangan saat pengesahan'})
      await expect(finance.getByText(/Rp\s*500\.000/)).toBeVisible()
      await expect(finance.getByText(/Rp\s*200\.000/)).toBeVisible()
      await assistant.getByRole('button',{name:'Muat ulang LPJ'}).click()
      await expect(assistant.getByText('Disahkan · Versi 2')).toBeVisible()
      await expect(assistant.getByRole('region',{name:'Realisasi keuangan saat pengesahan'})).toHaveCount(0)

      await page.getByRole('button',{name:'Buka lampiran arsip'}).click()
      const [attachment] = await Promise.all([page.waitForEvent('download',{timeout:12000}),page.getByRole('button',{name:'Unduh kegiatan.txt'}).click()])
      expect(await readFile(await attachment.path(),'utf8')).toBe('Bukti kegiatan sintetis')
      const [download] = await Promise.all([
        page.waitForEvent('download',{timeout:12000}),
        page.getByRole('button',{name:'Unduh PDF LPJ'}).click(),
      ])
      expect(download.suggestedFilename()).toBe('lpj-v2.pdf')
      expect((await readFile(await download.path())).subarray(0,8).toString()).toBe('%PDF-1.7')

      await page.getByRole('dialog',{name:'LPJ event'}).getByRole('button',{name:'Tutup panel'}).click()
      await page.getByRole('button',{name:'Program',exact:true}).click()
      await page.getByRole('button',{name:'Perbarui program'}).click()
      await expect(program.getByText('1 LPJ disahkan',{exact:false})).toBeVisible()

    } finally {
      await assistant.close()
      await recipient.close()
    }
  } finally { await harness.runtime.dispose() }
})
