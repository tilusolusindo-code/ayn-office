import { expect, test } from '@playwright/test'
import { startAccessHarness, testEmail } from '../support/access'

test('pimpinan membuat program dan event lalu melihat struktur kepanitiaan', async ({ page }) => {
  test.setTimeout(60_000)
  const harness = await startAccessHarness()
  try {
    await harness.database.batch([
      harness.database.prepare("INSERT INTO workspaces VALUES ('pora-e2e','PORA sintetis')"),
      harness.database.prepare("INSERT INTO identities VALUES ('pora-e2e-owner',?,unixepoch())").bind(testEmail('pora-e2e-owner')),
      harness.database.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
        VALUES ('pora-e2e-owner','pora-e2e-owner','pora-e2e','owner',NULL,unixepoch(),unixepoch()+7200)`),
    ])
    const jwt = await harness.assertion('pora-e2e-owner')
    await page.route(/\/api\/v1\/(auth\/.*|pora\/.*)/, async (route) => {
      const incoming = route.request()
      const headers = new Headers(await incoming.allHeaders())
      headers.set('Cf-Access-Jwt-Assertion',jwt)
      const response = await harness.app.request(incoming.url(), { method:incoming.method(),headers,body:incoming.postData() },harness.bindings)
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()})
    })
    await page.goto('/')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    await page.getByRole('button',{name:'Buka PORA Office'}).click()
    await page.getByLabel('Nama program').fill('Program uji PORA')
    await page.getByLabel('Rincian program').fill('Rincian sintetis')
    await page.getByRole('button',{name:'Simpan program'}).click()
    const program = page.getByRole('listitem').filter({hasText:'Program uji PORA'})
    await expect(program).toBeVisible()
    await program.getByRole('button',{name:'Lihat event program'}).click()
    await page.getByLabel('Nama event').fill('Event uji PORA')
    await page.getByLabel('Mulai (waktu perangkat)').fill('2027-03-01T08:00')
    await page.getByLabel('Selesai (waktu perangkat)').fill('2027-03-01T09:00')
    await page.getByLabel('Lokasi',{exact:true}).fill('Lokasi uji sintetis')
    await page.getByRole('button',{name:'Simpan event'}).click()
    await expect(page.getByRole('heading',{name:'Event uji PORA'})).toBeVisible()
    expect(await harness.database.prepare("SELECT count(*) AS n FROM access_events WHERE workspace_id='pora-e2e' AND name='Event uji PORA'").first('n')).toBe(1)
    const id = await harness.database.prepare("SELECT id FROM pora_events WHERE workspace_id='pora-e2e'").first<string>('id')
    await page.getByRole('button',{name:'Lihat kepanitiaan'}).click()
    const structure = page.getByRole('region',{name:'Struktur kepanitiaan'})
    await expect(structure.getByText('Belum ada panitia aktif pada cakupan ini.')).toBeVisible()
    await harness.database.batch([
      harness.database.prepare("INSERT INTO access_divisions VALUES ('pora-e2e',?,'divisi-acara','Divisi Acara')").bind(id),
      harness.database.prepare("INSERT INTO identities VALUES ('pora-e2e-pa',?,unixepoch()),('pora-e2e-chair',?,unixepoch()),('pora-e2e-team',?,unixepoch())")
        .bind(testEmail('pora-e2e-pa'),testEmail('pora-e2e-chair'),testEmail('pora-e2e-team')),
      harness.database.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,event_id,division_id,parent_id,starts_at,expires_at) VALUES
        ('pora-e2e-pa','pora-e2e-pa','pora-e2e','assistant',NULL,NULL,'pora-e2e-owner',unixepoch(),unixepoch()+6500),
        ('pora-e2e-chair','pora-e2e-chair','pora-e2e','event_lead',?,NULL,'pora-e2e-pa',unixepoch(),unixepoch()+5500),
        ('pora-e2e-team','pora-e2e-team','pora-e2e','division_lead',?,'divisi-acara','pora-e2e-chair',unixepoch(),unixepoch()+4500)`)
        .bind(id,id),
    ])
    await structure.getByRole('button',{name:'Perbarui divisi'}).click()
    await structure.getByRole('button',{name:'Perbarui panitia'}).click()
    await expect(structure.getByText('Ketua pelaksana · Tingkat event')).toBeVisible()
    await structure.getByRole('button',{name:'Divisi Acara',exact:true}).click()
    await expect(structure.getByText('Ketua divisi · Divisi Acara')).toBeVisible()
    await expect(structure.getByText('Ketua pelaksana · Tingkat event')).toHaveCount(0)
  } finally { await harness.runtime.dispose() }
})
