import { expect,test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { startAccessHarness } from '../support/access'

test('PA mengarsipkan surat dan pimpinan memfinalisasi dokumen dari template',async({page,browser,baseURL})=>{
  test.setTimeout(60_000)
  const harness = await startAccessHarness()
  const owner = await browser.newPage({viewport:page.viewportSize() ?? undefined})
  try {
    await harness.database.batch([
      harness.database.prepare("INSERT INTO workspaces VALUES ('secretariat-ui','Kantor sintetis')"),
      harness.database.prepare("INSERT INTO identities VALUES ('chief','chief@example.invalid',unixepoch()),('assistant','assistant@example.invalid',unixepoch())"),
      harness.database.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('chief','chief','secretariat-ui','owner',NULL,unixepoch(),unixepoch()+7200),
        ('assistant','assistant','secretariat-ui','assistant','chief',unixepoch(),unixepoch()+3600)`),
    ])
    async function open(target:Page,subject:string) {
      const jwt = await harness.assertion(subject)
      await target.route(/\/api\/v1\/(auth\/session|secretariat\/)/,async(route)=>{
        const incoming = route.request()
        const headers = new Headers(await incoming.allHeaders())
        headers.set('Cf-Access-Jwt-Assertion',jwt)
        const sent = incoming.postDataBuffer()
        const result = await harness.app.request(incoming.url(),{method:incoming.method(),headers,body:sent?new Uint8Array(sent):undefined},harness.bindings)
        await route.fulfill({status:result.status,headers:Object.fromEntries(result.headers),body:Buffer.from(await result.arrayBuffer())})
      })
      await target.goto(new URL('/#secretariat-title',baseURL).href)
      await target.getByRole('button',{name:'Masuk',exact:true}).click()
      await target.getByRole('button',{name:'Buka register surat'}).click()
      return target.getByRole('region',{name:'Sekretariat'})
    }
    const pa = await open(page,'assistant')
    const paSummary = pa.locator('dl[aria-label="Rekap surat pada halaman ini"]')
    await expect(pa.getByText(/Belum ada surat pada register ini/)).toBeVisible()
    await expect(paSummary.locator('dd')).toHaveText(['0','0','0'])
    await pa.getByLabel('Nomor surat').fill('SYN-UI-001')
    await pa.getByLabel('Tanggal surat').fill('2027-01-02')
    await pa.getByLabel('Instansi pengirim atau tujuan').fill('Instansi sintetis')
    await pa.getByLabel('Perihal surat').fill('Undangan rapat sintetis')
    await pa.getByRole('button',{name:'Simpan surat'}).click()
    const paLetter = pa.getByRole('listitem').filter({hasText:'Undangan rapat sintetis'})
    await expect(paLetter).toContainText('Tercatat')
    await expect(paSummary.locator('dd')).toHaveText(['0','1','0'])
    const chief = await open(owner,'chief')
    const chiefLetter = chief.getByRole('listitem').filter({hasText:'Undangan rapat sintetis'})
    await chiefLetter.getByRole('button',{name:'Disposisikan surat'}).click()
    await chiefLetter.getByRole('combobox',{name:'PA penerima'}).selectOption('assistant')
    await chiefLetter.getByLabel('Instruksi disposisi').fill('Siapkan agenda sintetis.')
    await chiefLetter.getByRole('button',{name:'Simpan disposisi'}).click()
    await expect(chiefLetter).toContainText('Didisposisikan')
    await expect(chief.locator('dl[aria-label="Rekap surat pada halaman ini"] dd')).toHaveText(['1','1','0'])
    await pa.getByRole('button',{name:'Perbarui register'}).click()
    await paLetter.getByRole('button',{name:'Arsipkan surat',exact:true}).click()
    await paLetter.getByRole('button',{name:'Ya, arsipkan surat'}).click()
    await expect(paLetter).toContainText('Diarsipkan')
    await expect(paSummary.locator('dd')).toHaveText(['0','1','0'])
    await expect(paLetter).toContainText('Siapkan agenda sintetis.')
    await pa.getByRole('button',{name:'Buka pusat dokumen'}).click()
    await pa.getByRole('button',{name:'Template',exact:true}).click()
    await pa.getByRole('button',{name:'Buat template',exact:true}).click()
    await pa.getByLabel('Judul dokumen').fill('Notulensi sintetis')
    await pa.getByLabel('Isi dokumen').fill('Rapat koordinasi — isi awal.')
    await pa.getByRole('button',{name:'Simpan template'}).click()
    await expect(pa.getByRole('button',{name:'Buka Notulensi sintetis'})).toBeVisible()
    await pa.getByRole('button',{name:'Dokumen',exact:true}).click()
    await pa.getByRole('button',{name:'Buat dokumen',exact:true}).click()
    await pa.getByLabel('Gunakan template').check()
    await pa.getByLabel('Template sumber').selectOption({label:'Notulensi sintetis · Versi 1'})
    await pa.getByRole('button',{name:'Simpan dokumen'}).click()
    const paDoc = pa.getByRole('region',{name:'Detail dokumen'})
    await expect(paDoc.getByLabel('Isi versi')).toHaveValue('Rapat koordinasi — isi awal.')
    await paDoc.getByRole('button',{name:'Buka lampiran arsip'}).click()
    await paDoc.getByLabel(/File lampiran arsip/).setInputFiles({name:'risalah.txt',mimeType:'text/plain',buffer:Buffer.from('Lampiran risalah sintetis')})
    await paDoc.getByRole('button',{name:'Unggah lampiran arsip'}).click()
    await expect(paDoc.getByRole('button',{name:'Unduh risalah.txt'})).toBeVisible()
    await paDoc.getByLabel('Isi versi').fill('Rapat koordinasi — revisi oleh PA.')
    await paDoc.getByRole('button',{name:'Simpan versi baru'}).click()
    await expect(paDoc.getByText('Versi 2 · Draf')).toBeVisible()
    await paDoc.getByRole('button',{name:'Riwayat versi'}).click()
    await paDoc.getByRole('button',{name:'Versi 1 · Notulensi sintetis'}).click()
    await expect(paDoc.getByText('Rapat koordinasi — isi awal.')).toBeVisible()
    await chief.getByRole('button',{name:'Buka pusat dokumen'}).click()
    await chief.getByRole('button',{name:'Buka Notulensi sintetis'}).click()
    const chiefDoc = chief.getByRole('region',{name:'Detail dokumen'})
    await expect(chiefDoc.getByLabel('Isi versi')).toHaveValue('Rapat koordinasi — revisi oleh PA.')
    await chiefDoc.getByRole('button',{name:'Finalisasi dokumen',exact:true}).click()
    await chiefDoc.getByRole('button',{name:'Ya, finalisasi dokumen'}).click()
    await expect(chiefDoc.getByText('Versi 3 · Final')).toBeVisible()
    await chiefDoc.getByRole('button',{name:'Buka lampiran arsip'}).click()
    const [attachment] = await Promise.all([owner.waitForEvent('download',{timeout:12000}),chiefDoc.getByRole('button',{name:'Unduh risalah.txt'}).click()])
    expect(await readFile(await attachment.path(),'utf8')).toBe('Lampiran risalah sintetis')
    await expect(chiefDoc.getByRole('button',{name:'Unggah lampiran arsip'})).toHaveCount(0)
    const downloaded = owner.waitForEvent('download',{timeout:12000})
    const [response] = await Promise.all([owner.waitForResponse((value)=>value.url().endsWith('/pdf'),{timeout:10000}),
      chiefDoc.getByRole('button',{name:'Unduh PDF'}).click()])
    expect(response.status()).toBe(200)
    const download = await downloaded
    expect(download.suggestedFilename()).toBe('dokumen-v3.pdf')
    expect((await readFile(await download.path())).subarray(0,8).toString()).toBe('%PDF-1.7')

  } finally {
    await owner.close()
    await harness.runtime.dispose()
  }
})
