import { expect, test } from '@playwright/test'
import { ownedCalendar, startGoogleHarness } from '../support/google'

test('PA menghubungkan Google, memilih kalender, lalu mencabut akses', async ({ page, baseURL }) => {
  const harness = await startGoogleHarness(baseURL!)
  try {
    const jwt = await harness.assertion('assistant')
    await page.route(/\/api\/v1\/(auth\/session|integrations\/google|workspaces\/[^/]+\/(agenda|integrations\/google))/, async (route) => {
      const request = route.request()
      const headers = new Headers(await request.allHeaders())
      headers.set('Cf-Access-Jwt-Assertion', jwt)
      const response = await harness.app.request(request.url(), {
        method: request.method(), headers, body: request.postData(),
      }, harness.bindings)
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() })
    })
    await page.route('https://accounts.google.com/o/oauth2/v2/auth?*', async (route) => {
      const { state, code } = harness.consent('browser', route.request().url())
      const result = new URL('/', baseURL)
      result.search = new URLSearchParams({ state: state!, code }).toString()
      await route.fulfill({ status: 302, headers: { Location: result.href } })
    })

    await page.goto('/')
    await page.getByRole('button', { name: 'Masuk', exact: true }).click()
    const panel = page.getByRole('region', { name: 'Google Calendar' })
    await panel.getByRole('button', { name: 'Hubungkan Google Calendar' }).click()
    await expect(panel.getByText('Akun Google terhubung. Pilih kalender tujuan.')).toBeVisible()
    await expect(page).toHaveURL(baseURL + '/')
    await panel.getByRole('button', { name: 'Pilih kalender' }).click()
    await panel.getByRole('combobox', { name: /Kalender tujuan/ }).selectOption(ownedCalendar.id)
    await panel.getByRole('button', { name: 'Simpan kalender' }).click()
    await expect(panel.getByText(`Kalender tujuan: ${ownedCalendar.name}`)).toBeVisible()
    await page.reload()
    await expect(panel.getByText(`Kalender tujuan: ${ownedCalendar.name}`)).toBeVisible()
    page.once('dialog', (dialog) => dialog.accept())
    await panel.getByRole('button', { name: 'Putuskan Google Calendar' }).click()
    await expect(panel.getByRole('button', { name: 'Hubungkan Google Calendar' })).toBeVisible()

    expect(harness.completed).toEqual(['browser'])
    expect(harness.revoked).toEqual(['synthetic-refresh-browser'])
  } finally {
    await harness.runtime.dispose()
  }
})
