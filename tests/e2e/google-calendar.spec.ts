import { expect, test } from '@playwright/test'
import { ownedCalendar, startGoogleHarness } from '../support/google'

test('PA memilih kalender, menyinkronkan agenda dan Meet, lalu mencabut akses', async ({ page, baseURL }) => {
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

    await page.goto('/#agenda-title')
    await page.getByRole('button', { name: 'Masuk', exact: true }).click()
    await page.getByText('Pengaturan Google Calendar',{exact:true}).click()
    const panel = page.getByRole('region', { name: 'Google Calendar' })
    await panel.getByRole('button', { name: 'Hubungkan Google Calendar' }).click()
    await expect(panel.getByText('Akun Google terhubung. Pilih kalender tujuan.')).toBeVisible()
    await expect(page).toHaveURL(baseURL + '/#agenda-title')
    await panel.getByRole('button', { name: 'Pilih kalender' }).click()
    await panel.getByRole('combobox', { name: /Kalender tujuan/ }).selectOption(ownedCalendar.id)
    await panel.getByRole('button', { name: 'Simpan kalender' }).click()
    await expect(panel.getByText(`Kalender tujuan: ${ownedCalendar.name}`)).toBeVisible()
    await page.reload()
    await page.getByText('Pengaturan Google Calendar',{exact:true}).click()
    await expect(panel.getByText(`Kalender tujuan: ${ownedCalendar.name}`)).toBeVisible()
    await page.locator('summary').getByText('Briefing hari ini',{exact:true}).click()
    const briefing = page.getByRole('region', { name: 'Briefing hari ini' })
    await page.getByRole('button', { name: 'Tambah agenda' }).click()
    const editor = page.getByRole('region', { name: 'Tambah agenda' })
    await editor.getByLabel('Judul').fill('Koordinasi sintetis')
    await editor.getByLabel('Catatan').fill('Catatan tetap di AYN')
    await editor.getByRole('button', { name: 'Simpan agenda' }).click()
    await expect(briefing.locator('dd').first()).toHaveText('1')

    const item = page.getByRole('article', { name: 'Koordinasi sintetis' })
    await item.getByRole('button',{name:/Koordinasi sintetis/}).click()
    const detail = page.getByRole('dialog',{name:'Koordinasi sintetis'})
    await detail.getByText('Google Calendar', { exact: true }).click()
    await detail.getByRole('checkbox', { name: 'Tambahkan Google Meet' }).check()
    await detail.getByRole('button', { name: 'Kirim ke Google' }).click()
    await expect(detail.getByText('Google Meet sedang disiapkan.')).toBeVisible()
    const [eventId] = harness.events.keys()
    expect(harness.eventWrites[0]?.event).not.toHaveProperty('description')
    harness.updateEvent(eventId!, { hangoutLink: 'https://meet.google.com/abc-defg-hij' })
    await detail.getByRole('button', { name: 'Sinkronkan ulang' }).click()
    await expect(detail.getByRole('link', { name: 'Buka Google Meet' })).toHaveAttribute('href', 'https://meet.google.com/abc-defg-hij')

    page.once('dialog', (dialog) => dialog.accept())
    await detail.getByRole('button', { name: 'Batalkan' }).click()
    await expect(item.getByText('Dibatalkan', { exact: true })).toBeVisible()
    await expect(briefing.locator('dd').last()).toHaveText('1')
    await item.getByRole('button',{name:/Koordinasi sintetis/}).click()
    await detail.getByText('Google Calendar', { exact: true }).click()
    await detail.getByRole('button', { name: 'Sinkronkan ulang' }).click()
    await expect(detail.getByText('Pembatalan tersinkron')).toBeVisible()
    expect(harness.events.size).toBe(0)
    await detail.getByRole('button',{name:'Tutup panel'}).click()

    harness.changePage(null, null, Response.json({
      items: [{
        id: 'browser-import', etag: '"review-1"', status: 'confirmed', summary: 'Undangan Google sintetis',
        start: { dateTime: '2090-02-01T09:00:00.000Z' }, end: { dateTime: '2090-02-01T10:00:00.000Z' },
      }],
      nextSyncToken: 'browser-cursor',
    }))
    await panel.getByText('Impor agenda dari Google').click()
    await expect(panel.getByText('Belum ada agenda untuk ditinjau.')).toBeVisible()
    expect(harness.changeCalls).toHaveLength(0)
    await panel.getByRole('button', { name: 'Periksa perubahan di Google' }).click()
    const candidate = panel.getByRole('article', { name: 'Undangan Google sintetis' })
    await expect(candidate).toBeVisible()
    page.once('dialog', (dialog) => dialog.accept())
    await candidate.getByRole('button', { name: 'Impor ke agenda bersama' }).click()
    await expect(panel.getByText('Salinan ditambahkan ke agenda bersama.')).toBeVisible()
    expect(harness.changeCalls).toHaveLength(1)
    expect(await harness.database.prepare("SELECT title FROM agenda_entries WHERE title = 'Undangan Google sintetis'").first('title'))
      .toBe('Undangan Google sintetis')


    harness.changePage('browser-cursor', null, Response.json({
      items: [{
        id: 'browser-import', etag: '"review-2"', status: 'confirmed', summary: 'Undangan Google diperbarui',
        start: { dateTime: '2090-02-01T11:00:00.000Z' }, end: { dateTime: '2090-02-01T12:00:00.000Z' },
      }],
      nextSyncToken: 'browser-review-cursor',
    }))
    await harness.database.prepare('UPDATE google_calendar_pull SET next_at = 0').run()
    await panel.getByRole('button', { name: 'Periksa perubahan di Google' }).click()
    const review = panel.getByRole('article', { name: 'Tinjau Undangan Google sintetis' })
    await expect(review.getByText(/Google · Undangan Google diperbarui/)).toBeVisible()
    const calls = harness.refreshCount()
    page.once('dialog', (dialog) => dialog.accept())
    await review.getByRole('button', { name: 'Terapkan versi Google' }).click()
    await expect(panel.getByText('Perubahan Google diterapkan.')).toBeVisible()
    expect(harness.refreshCount()).toBe(calls)
    expect(await harness.database.prepare("SELECT title FROM agenda_entries WHERE title = 'Undangan Google diperbarui'").first('title'))
      .toBe('Undangan Google diperbarui')

    page.once('dialog', (dialog) => dialog.accept())
    await panel.getByRole('button', { name: 'Putuskan Google Calendar' }).click()
    await expect(panel.getByRole('button', { name: 'Hubungkan Google Calendar' })).toBeVisible()

    expect(harness.completed).toEqual(['browser'])
    expect(harness.revoked).toEqual(['synthetic-refresh-browser'])
  } finally {
    await harness.runtime.dispose()
  }
})
