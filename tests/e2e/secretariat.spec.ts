import { expect,test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { startAccessHarness } from '../support/access'

test('PA mencatat surat, menerima disposisi pimpinan, lalu mengarsipkan surat',async({page,browser,baseURL})=>{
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
        const result = await harness.app.request(incoming.url(),{method:incoming.method(),headers,body:incoming.postData()},harness.bindings)
        await route.fulfill({status:result.status,headers:Object.fromEntries(result.headers),body:await result.text()})
      })
      await target.goto(baseURL!)
      await target.getByRole('button',{name:'Masuk',exact:true}).click()
      await target.getByRole('button',{name:'Buka register surat'}).click()
      return target.getByRole('region',{name:'Sekretariat'})
    }
    const pa = await open(page,'assistant')
    await pa.getByLabel('Nomor surat').fill('SYN-UI-001')
    await pa.getByLabel('Tanggal surat').fill('2027-01-02')
    await pa.getByLabel('Instansi pengirim atau tujuan').fill('Instansi sintetis')
    await pa.getByLabel('Perihal surat').fill('Undangan rapat sintetis')
    await pa.getByRole('button',{name:'Simpan surat'}).click()
    const paLetter = pa.getByRole('listitem').filter({hasText:'Undangan rapat sintetis'})
    await expect(paLetter).toContainText('Tercatat')
    const chief = await open(owner,'chief')
    const chiefLetter = chief.getByRole('listitem').filter({hasText:'Undangan rapat sintetis'})
    await chiefLetter.getByRole('button',{name:'Disposisikan surat'}).click()
    await chiefLetter.getByRole('combobox',{name:'PA penerima'}).selectOption('assistant')
    await chiefLetter.getByLabel('Instruksi disposisi').fill('Siapkan agenda sintetis.')
    await chiefLetter.getByRole('button',{name:'Simpan disposisi'}).click()
    await expect(chiefLetter).toContainText('Didisposisikan')
    await pa.getByRole('button',{name:'Perbarui register'}).click()
    await paLetter.getByRole('button',{name:'Arsipkan surat',exact:true}).click()
    await paLetter.getByRole('button',{name:'Ya, arsipkan surat'}).click()
    await expect(paLetter).toContainText('Diarsipkan')
    await expect(paLetter).toContainText('Siapkan agenda sintetis.')
  } finally {
    await owner.close()
    await harness.runtime.dispose()
  }
})
