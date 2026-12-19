import { expect, test } from '@playwright/test'
import { startAccessHarness, testEmail } from '../support/access'

test('pengelola mengalihkan tugas dan penerima lama kehilangan akses', async ({ page, browser }) => {
  test.setTimeout(60_000)
  const harness = await startAccessHarness()
  const formerContext = await browser.newContext()
  const nextContext = await browser.newContext()
  try {
    const taskId = crypto.randomUUID()
    await harness.database.batch([
      harness.database.prepare("INSERT INTO workspaces VALUES ('transfer-office','Kantor Pengalihan Uji')"),
      harness.database.prepare(`
        INSERT INTO identities(subject,email,created_at) VALUES
        ('e2e-transfer-owner',?,unixepoch()),('e2e-transfer-first',?,unixepoch()),('e2e-transfer-next',?,unixepoch())
      `).bind(testEmail('e2e-transfer-owner'), testEmail('e2e-transfer-first'), testEmail('e2e-transfer-next')),
      harness.database.prepare(`
        INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('e2e-transfer-owner','e2e-transfer-owner','transfer-office','owner',NULL,unixepoch(),unixepoch()+7200),
        ('e2e-transfer-first','e2e-transfer-first','transfer-office','assistant','e2e-transfer-owner',unixepoch(),unixepoch()+3600),
        ('e2e-transfer-next','e2e-transfer-next','transfer-office','assistant','e2e-transfer-owner',unixepoch(),unixepoch()+3600)
      `),
      harness.database.prepare(`
        INSERT INTO team_tasks(id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,
          title,description,due_at,created_at)
        VALUES (?,'e2e-transfer-first','e2e-transfer-owner','e2e-transfer-owner','Tugas pengalihan sintetis','',unixepoch()+1800,unixepoch())
      `).bind(taskId),
    ])
    const former = await formerContext.newPage()
    const next = await nextContext.newPage()
    for (const [target, subject] of [[page,'e2e-transfer-owner'],[former,'e2e-transfer-first'],[next,'e2e-transfer-next']] as const) {
      const jwt = await harness.assertion(subject)
      await target.route(/\/api\/v1\/(auth\/.*|team\/.*|access\/notifications(?:\/.*)?)/, async (route) => {
        const incoming = route.request()
        const headers = new Headers(await incoming.allHeaders())
        headers.set('Cf-Access-Jwt-Assertion',jwt)
        const payload = incoming.postDataBuffer()
        const response = await harness.app.request(incoming.url(),{
          method:incoming.method(),headers,body:payload ? Uint8Array.from(payload) : undefined,
        },harness.bindings)
        await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
      })
      await target.goto('/#team-office-title')
      await target.getByRole('button',{name:'Masuk',exact:true}).click()
    }
    await page.getByRole('button',{name:/Tugas pengalihan sintetis/}).click()
    const reviewerTask = page.locator('.workspace-detail').filter({hasText:'Tugas pengalihan sintetis'})
    await former.getByRole('button',{name:/Tugas pengalihan sintetis/}).click()
    const oldTask = former.locator('.workspace-detail').filter({hasText:'Tugas pengalihan sintetis'})
    await expect(oldTask).toBeVisible()
    await expect(next.getByText('Belum ada tugas pada mandat ini.')).toBeVisible()
    await oldTask.getByRole('button',{name:'Buka lampiran'}).click()
    await oldTask.getByLabel('File lampiran').setInputFiles({
      name:'bukti.txt',mimeType:'text/plain',buffer:Buffer.from('Bukti sintetis'),
    })
    await oldTask.getByRole('button',{name:'Unggah lampiran'}).click()
    await expect(oldTask.getByText('Lampiran tersimpan.')).toBeVisible()
    await expect(oldTask.getByRole('link',{name:'bukti.txt'})).toBeVisible()
    await reviewerTask.getByRole('button',{name:'Alihkan tugas',exact:true}).click()
    await reviewerTask.getByLabel('Penerima baru').selectOption('e2e-transfer-next')
    await reviewerTask.getByLabel('Alasan pengalihan').fill('Pemerataan beban kerja sintetis')
    await expect(reviewerTask.getByRole('button',{name:'Konfirmasi pengalihan'})).toBeDisabled()
    await reviewerTask.getByRole('checkbox').check()
    await reviewerTask.getByRole('button',{name:'Konfirmasi pengalihan'}).click()
    await expect(reviewerTask.getByText('Tugas dialihkan.',{exact:true})).toBeVisible()
    await expect(reviewerTask).toContainText(testEmail('e2e-transfer-next'))
    await oldTask.getByRole('button',{name:'Perbarui detail'}).click()
    await expect(oldTask).toHaveCount(0)
    await next.getByRole('button',{name:'Perbarui tugas'}).click()
    await expect(next.getByRole('listitem').filter({hasText:'Tugas pengalihan sintetis'})).toContainText('Ditugaskan')
    await next.getByRole('button',{name:/Tugas pengalihan sintetis/}).click()
    const nextTask = next.locator('.workspace-detail').filter({hasText:'Tugas pengalihan sintetis'})
    await nextTask.getByRole('button',{name:'Buka lampiran'}).click()
    await expect(nextTask.getByRole('link',{name:'bukti.txt'})).toHaveAttribute('href', /generation=2$/)
    await next.evaluate(()=>{window.location.hash='access-notifications-title'})
    await next.getByRole('button',{name:'Lihat notifikasi'}).click()
    const notification = next.getByRole('region',{name:'Notifikasi akses, tugas dan persetujuan'})
      .getByRole('listitem').filter({hasText:'Tugas dialihkan kepada Anda'})
    await expect(notification).toContainText('Tugas pengalihan sintetis')
  } finally {
    await nextContext.close()
    await formerContext.close()
    await harness.runtime.dispose()
  }
})
