import { expect, test } from '@playwright/test'

test('owner membuat link, set password, lalu masuk dengan password', async ({ page }) => {
  test.setTimeout(90_000)
  const { startAccessHarness, testEmail } = await import('../support/access')
  const harness = await startAccessHarness()
  try {
    const email = testEmail('password-owner')
    await harness.database.batch([
      harness.database.prepare("INSERT INTO workspaces VALUES ('browser-office', 'Kantor Uji')"),
      harness.database.prepare("INSERT INTO identities(subject,email,created_at) VALUES ('password-owner', ?, unixepoch())").bind(email),
      harness.database.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,starts_at,expires_at)
        VALUES ('password-mandate','password-owner','browser-office','owner',unixepoch(),unixepoch()+3600)`),
    ])
    const jwt = await harness.assertion('password-owner')

    // Stands in for Cloudflare Access; the API and D1 are real.
    await page.route(/\/api\/v1\/auth\//, async (route) => {
      const incoming = route.request()
      const headers = new Headers(await incoming.allHeaders())
      headers.set('Cf-Access-Jwt-Assertion', jwt)
      const response = await harness.app.request(incoming.url(),
        { method: incoming.method(), headers, body: incoming.postData() }, harness.bindings)
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() })
    })

    const openSettings = () => page.getByRole('navigation', { name: 'Pintasan akun' })
      .getByRole('link', { name: 'Profil dan pengaturan' }).click()

    await page.goto('/')
    await page.getByRole('button', { name: 'Masuk', exact: true }).click()
    await openSettings()
    await page.getByText('Link password', { exact: true }).click()
    await page.getByLabel('Email anggota').fill(email)
    await page.getByRole('button', { name: 'Buat link password' }).click()
    const link = await page.getByLabel('Link', { exact: true }).inputValue()
    await page.getByRole('button', { name: 'Close' }).or(page.getByRole('button', { name: /Tutup/ })).first().click()
    await page.getByText('Keamanan dan bantuan', { exact: true }).click()
    await page.getByRole('button', { name: 'Akhiri sesi aplikasi' }).click()

    await page.goto('about:blank')
    await page.goto(link)
    await page.getByLabel('Password baru').fill('kata sandi uji coba')
    await page.getByLabel('Ulangi password').fill('kata sandi uji coba')
    await page.getByRole('button', { name: 'Simpan password' }).click()
    await page.getByRole('button', { name: 'Lanjut masuk' }).click()

    await page.getByText('Masuk dengan email dan password', { exact: true }).click()
    await page.getByLabel('Email', { exact: true }).fill(email)
    await page.getByLabel('Password', { exact: true }).fill('kata sandi uji coba')
    await page.getByRole('button', { name: 'Masuk dengan password' }).click()
    await expect(page.getByRole('region', { name: 'Ringkasan hari ini' })).toBeVisible()
  } finally {
    await harness.runtime.dispose()
  }
})

test('link password dibuka saat sudah masuk menampilkan lembar atur password', async ({ page }) => {
  test.setTimeout(90_000)
  const { startAccessHarness, testEmail } = await import('../support/access')
  const harness = await startAccessHarness()
  try {
    const email = testEmail('password-signed')
    await harness.database.batch([
      harness.database.prepare("INSERT INTO workspaces VALUES ('browser-office', 'Kantor Uji')"),
      harness.database.prepare("INSERT INTO identities(subject,email,created_at) VALUES ('password-signed', ?, unixepoch())").bind(email),
      harness.database.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,starts_at,expires_at)
        VALUES ('password-signed-mandate','password-signed','browser-office','owner',unixepoch(),unixepoch()+3600)`),
    ])
    const jwt = await harness.assertion('password-signed')
    await page.route(/\/api\/v1\/auth\//, async (route) => {
      const incoming = route.request()
      const headers = new Headers(await incoming.allHeaders())
      headers.set('Cf-Access-Jwt-Assertion', jwt)
      const response = await harness.app.request(incoming.url(),
        { method: incoming.method(), headers, body: incoming.postData() }, harness.bindings)
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() })
    })

    await page.goto('/')
    await page.getByRole('button', { name: 'Masuk', exact: true }).click()
    await page.getByRole('navigation', { name: 'Pintasan akun' }).getByRole('link', { name: 'Profil dan pengaturan' }).click()
    // Rows explain themselves instead of showing a bare label.
    await expect(page.getByText('Pemilik: buat tautan agar anggota mengatur password')).toBeVisible()
    await expect(page.getByText('Perlu password lama; belum punya? Minta Link password')).toBeVisible()
    await page.getByText('Link password', { exact: true }).click()
    await page.getByLabel('Email anggota').fill(email)
    await page.getByRole('button', { name: 'Buat link password' }).click()
    const link = await page.getByLabel('Link', { exact: true }).inputValue()

    // Still signed in: the link must open the set-password sheet, not drop to Beranda.
    await page.goto('about:blank')
    await page.goto(link)
    const sheet = page.getByRole('dialog', { name: 'Atur password' })
    await expect(sheet).toBeVisible()
    await sheet.getByLabel('Password baru').fill('kata sandi uji coba')
    await sheet.getByLabel('Ulangi password').fill('kata sandi uji coba')
    await sheet.getByRole('button', { name: 'Simpan password' }).click()
    await expect(sheet.getByText('Password tersimpan.')).toBeVisible()
    await sheet.getByRole('button', { name: 'Tutup', exact: true }).click()
    await expect(sheet).toBeHidden()
  } finally {
    await harness.runtime.dispose()
  }
})

