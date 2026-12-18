import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { startAccessHarness } from '../support/access'

test('pengaju dan pemeriksa mencatat serta merekonsiliasi kas sintetis', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000)
  const harness = await startAccessHarness()
  const reviewer = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  try {
    await harness.database.batch([
      harness.database.prepare("INSERT INTO workspaces VALUES ('finance-ui','Kas sintetis')"),
      harness.database.prepare("INSERT INTO identities VALUES ('finance-owner','finance-owner@example.invalid',unixepoch()),('finance-reviewer','finance-reviewer@example.invalid',unixepoch())"),
      harness.database.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('finance-owner','finance-owner','finance-ui','owner',NULL,unixepoch(),unixepoch()+7200),
        ('finance-reviewer','finance-reviewer','finance-ui','treasurer','finance-owner',unixepoch(),unixepoch()+3600)`),
    ])
    async function open(target:Page,subject:string) {
      const jwt = await harness.assertion(subject)
      await target.route(/\/api\/v1\/(auth\/session|finance\/)/, async (route) => {
        const incoming = route.request()
        const headers = new Headers(await incoming.allHeaders())
        headers.set('Cf-Access-Jwt-Assertion',jwt)
        const payload = incoming.postDataBuffer()
        const response = await harness.app.request(incoming.url(),{method:incoming.method(),headers,body:payload?new Uint8Array(payload):undefined},harness.bindings)
        await route.fulfill({ status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer()) })
      })
      await target.goto(baseURL!)
      await target.getByRole('button',{name:'Masuk',exact:true}).click()
      await target.getByRole('button',{name:'Buka buku kas'}).click()
      return target.getByRole('region',{name:'Keuangan'})
    }
    const own = await open(page,'finance-owner')
    await own.getByRole('combobox',{name:'Jenis transaksi'}).selectOption('expense')
    await own.getByLabel('Jumlah rupiah').fill('350000')
    await own.getByLabel('Tanggal transaksi').fill('2027-01-02')
    await own.getByLabel('Keterangan transaksi').fill('Penerimaan sintetis')
    await own.getByRole('button',{name:'Ajukan transaksi'}).click()
    const ownRow = own.getByRole('listitem').filter({hasText:'Penerimaan sintetis'})
    await expect(ownRow).toContainText('Menunggu persetujuan')
    await expect(ownRow.getByRole('button',{name:'Setujui',exact:true})).toHaveCount(0)

    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/1EAAAAASUVORK5CYII=','base64')
    await ownRow.getByRole('button',{name:'Buka bukti transaksi'}).click()
    await ownRow.getByLabel('File bukti',{exact:false}).setInputFiles({name:'bukti-sintetis.png',mimeType:'image/png',buffer:png})
    await ownRow.getByRole('button',{name:'Unggah bukti transaksi'}).click()
    await expect(ownRow.getByText('Bukti transaksi tersimpan.')).toBeVisible()

    const review = await open(reviewer,'finance-reviewer')
    const row = review.getByRole('listitem').filter({hasText:'Penerimaan sintetis'})
    await row.getByRole('button',{name:'Buka bukti transaksi'}).click()
    const [receipt] = await Promise.all([
      reviewer.waitForEvent('download',{timeout:10000}),
      row.getByRole('button',{name:'Unduh bukti-sintetis.png'}).click(),
    ])
    expect(receipt.suggestedFilename()).toBe('bukti-sintetis.png')
    expect(await readFile(await receipt.path())).toEqual(png)
    await row.getByRole('button',{name:'Setujui',exact:true}).click()
    await row.getByRole('button',{name:'Simpan setujui'}).click()
    await expect(row).toContainText('Disetujui')
    await row.getByRole('button',{name:'Cocokkan bukti',exact:true}).click()
    await row.getByLabel('Referensi bukti').fill('Bukti sintetis 001')
    await row.getByRole('button',{name:'Simpan cocokkan bukti'}).click()
    await expect(row).toContainText('Direkonsiliasi')
    await own.getByRole('button',{name:'Perbarui buku kas'}).click()
    await expect(ownRow).toContainText('Direkonsiliasi')
    await expect(ownRow).toContainText('Bukti sintetis 001')
    await own.getByRole('button',{name:'Buka RAB'}).click()
    const ownerBudget = own.getByRole('region',{name:'Rencana anggaran biaya'})
    await ownerBudget.getByLabel('Uraian anggaran').fill('RAB sintetis')
    await ownerBudget.getByLabel('Kuantitas').fill('2')
    await ownerBudget.getByLabel('Harga satuan rupiah').fill('250000')
    await ownerBudget.getByRole('button',{name:'Ajukan baris RAB'}).click()
    await expect(ownerBudget.getByText('RAB sintetis')).toBeVisible()
    await review.getByRole('button',{name:'Buka RAB'}).click()
    const reviewerBudget = review.getByRole('region',{name:'Rencana anggaran biaya'})
    await reviewerBudget.getByRole('button',{name:'Setujui baris RAB'}).click()
    await expect(reviewerBudget.getByText(/Anggaran disetujui Rp\s*500\.000 · Realisasi Rp\s*350\.000/)).toBeVisible()
    await own.getByRole('button',{name:'Ekspor buku kas'}).click()
    await own.getByLabel('Tanggal awal ekspor').fill('2027-01-01')
    await own.getByLabel('Tanggal akhir ekspor').fill('2027-01-31')
    const [download] = await Promise.all([page.waitForEvent('download'),own.getByRole('button',{name:'Unduh CSV',exact:true}).click()])
    expect(download.suggestedFilename()).toBe('buku-kas-2027-01-01-2027-01-31.csv')
    expect(await readFile(await download.path(),'utf8')).toContain('2027-01-02,expense,350000,"Penerimaan sintetis",reconciled,"Bukti sintetis 001"')
    const reimbursement = reviewer.getByRole('region',{name:'Penggantian biaya'})
    await reimbursement.getByRole('button',{name:'Buka penggantian biaya'}).click()
    await reimbursement.getByLabel('Jumlah penggantian (Rp)').fill('125000')
    await reimbursement.getByLabel('Tanggal biaya').fill('2025-03-04')
    await reimbursement.getByLabel('Keterangan biaya').fill('Biaya penggantian sintetis')
    await reimbursement.getByRole('button',{name:'Ajukan penggantian biaya'}).click()
    const claim = reimbursement.getByRole('listitem').filter({hasText:'Biaya penggantian sintetis'})
    await expect(claim).toContainText('Menunggu persetujuan')
    await own.getByRole('button',{name:'Perbarui buku kas'}).click()
    const claimLedger = own.getByRole('listitem').filter({hasText:'Biaya penggantian sintetis'})
    await claimLedger.getByRole('button',{name:'Setujui',exact:true}).click()
    await claimLedger.getByRole('button',{name:'Simpan setujui'}).click()
    await expect(claimLedger).toContainText('Menunggu pembayaran')
    await claimLedger.getByRole('button',{name:'Catat pembayaran'}).click()
    await claimLedger.getByLabel('Tanggal pembayaran').fill('2025-03-06')
    await claimLedger.getByLabel('Referensi bukti').fill('Pembayaran sintetis 001')
    await claimLedger.getByRole('button',{name:'Simpan cocokkan bukti'}).click()
    await expect(claimLedger).toContainText('Dibayar 2025-03-06')
    await reimbursement.getByRole('button',{name:'Perbarui pengajuan saya'}).click()
    await expect(claim).toContainText('Pembayaran tercatat')
    const program = crypto.randomUUID()
    const event = crypto.randomUUID()
    await harness.database.batch([
      harness.database.prepare(`INSERT INTO pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
        VALUES ('finance-ui',?,'Program sintetis','','finance-owner','finance-owner',unixepoch(),unixepoch())`).bind(program),
      harness.database.prepare(`INSERT INTO pora_events(workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,
        created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
        VALUES ('finance-ui',?,?,'Event sintetis','','',1,2,'finance-owner','finance-owner',unixepoch(),unixepoch())`).bind(event,program),
      harness.database.prepare("INSERT INTO access_divisions(workspace_id,event_id,id,name) VALUES ('finance-ui',?,'tim-acara','Tim acara')").bind(event),
    ])
    await own.getByRole('button',{name:'Tutup RAB'}).click()
    await own.getByRole('button',{name:'Buka RAB'}).click()
    await ownerBudget.getByLabel('Lingkup program RAB').selectOption({label:'Program sintetis'})
    await ownerBudget.getByLabel('Uraian anggaran').fill('Anggaran program sintetis')
    await ownerBudget.getByLabel('Kuantitas').fill('1')
    await ownerBudget.getByLabel('Harga satuan rupiah').fill('100000')
    await ownerBudget.getByRole('button',{name:'Ajukan baris RAB'}).click()
    await expect(ownerBudget.getByText('Anggaran program sintetis')).toBeVisible()
    const [programCsv] = await Promise.all([page.waitForEvent('download',{timeout:12000}),
      ownerBudget.getByRole('button',{name:'Unduh CSV RAB'}).click()])
    expect(await readFile(await programCsv.path(),'utf8')).toContain('Anggaran program sintetis')
    await own.getByRole('button',{name:'Tutup buku kas'}).click()
    await own.getByRole('button',{name:'Buka buku kas'}).click()
    await own.getByRole('combobox',{name:'Buku kas',exact:true}).selectOption({label:'Event sintetis'})
    await own.getByRole('button',{name:'Buka RAB'}).click()
    await ownerBudget.getByLabel('Lingkup divisi RAB').selectOption({label:'Tim acara'})
    await ownerBudget.getByLabel('Uraian anggaran').fill('Anggaran divisi sintetis')
    await ownerBudget.getByLabel('Kuantitas').fill('2')
    await ownerBudget.getByLabel('Harga satuan rupiah').fill('140000')
    await ownerBudget.getByRole('button',{name:'Ajukan baris RAB'}).click()
    await expect(ownerBudget.getByText('Anggaran divisi sintetis')).toBeVisible()
  } finally {
    await reviewer.close()
    await harness.runtime.dispose()
  }
})
