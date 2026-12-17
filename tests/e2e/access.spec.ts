import { expect, test } from '@playwright/test'

test('akses privat ditolak tanpa sesi dan token undangan dihapus dari URL sebelum dikirim', async ({ page, request, baseURL }) => {
  expect((await request.get('/api/v1/auth/session')).status()).toBe(401)
  const token = 'a'.repeat(64)
  await page.goto(`/#undangan=${token}`)
  await expect(page.getByRole('button', { name: 'Terima undangan' })).toBeEnabled()
  await expect(page).toHaveURL(baseURL + '/')

  const pending = page.waitForRequest((candidate) => candidate.url().endsWith('/auth/invitations/accept'))
  await page.getByRole('button', { name: 'Terima undangan' }).click()
  const sent = await pending
  expect(sent.postDataJSON()).toEqual({ token })
  expect(sent.url()).not.toContain(token)
  await expect(page.getByText('Masuk melalui Cloudflare Access dengan email penerima undangan.')).toBeVisible()
  expect(await page.context().cookies()).toEqual([])
})

test('penerima undangan membuka, memuat ulang, lalu mencabut sesi aplikasi', async ({ page }) => {
  const { startAccessHarness, testEmail } = await import('../support/access')
  const { hashToken, opaqueToken } = await import('../../apps/api/src/access/repository')
  const harness = await startAccessHarness()
  try {
    const subject = 'browser-recipient'
    const token = opaqueToken()
    await harness.database.batch([
      harness.database.prepare("INSERT INTO workspaces VALUES ('browser-office', 'Kantor Uji')"),
      harness.database.prepare(`
        INSERT INTO invitations(id, token_hash, email, workspace_id, role, issued_at, expires_at, membership_expires_at)
        VALUES ('browser-invitation', ?, ?, 'browser-office', 'owner', unixepoch(), unixepoch() + 120, unixepoch() + 3600)
      `).bind(await hashToken(token), testEmail(subject)),
    ])
    const jwt = await harness.assertion(subject)

    // The fixture stands in for the edge injection of an Access assertion. Auth itself uses real Hono and D1.
    await page.route('**/api/v1/auth/**', async (route) => {
      const incoming = route.request()
      const headers = new Headers(await incoming.allHeaders())
      headers.set('Cf-Access-Jwt-Assertion', jwt)
      const response = await harness.app.request(incoming.url(), {
        method: incoming.method(),
        headers,
        body: incoming.postData(),
      }, harness.bindings)
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      })
    })

    await page.goto(`/#undangan=${token}`)
    await page.getByRole('button', { name: 'Terima undangan' }).click()
    await expect(page.getByText('Kantor Uji · Pimpinan')).toBeVisible()
    await page.reload()
    await expect(page.getByText('Kantor Uji · Pimpinan')).toBeVisible()
    await page.getByRole('button', { name: 'Akhiri sesi aplikasi' }).click()
    await expect(page.getByRole('button', { name: 'Masuk', exact: true })).toBeVisible()
    expect(await harness.database.prepare("SELECT count(*) FROM access_audit WHERE action = 'session.revoked'").first<number>('count(*)')).toBe(1)
  } finally {
    await harness.runtime.dispose()
  }
})
