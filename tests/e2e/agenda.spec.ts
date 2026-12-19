import { expect, test } from '@playwright/test'
import { startAgendaHarness } from '../support/agenda'

test('PA menjadwalkan, mengubah, dan membatalkan agenda tersimpan lewat browser', async ({ page }) => {
  const harness = await startAgendaHarness()
  try {
    const jwt = await harness.assertion('assistant')
    await page.route(/\/api\/v1\/(auth\/session|workspaces\/[^/]+\/agenda)/, async (route) => {
      const request = route.request()
      const headers = new Headers(await request.allHeaders())
      headers.set('Cf-Access-Jwt-Assertion', jwt)
      const response = await harness.app.request(request.url(), {
        method: request.method(), headers, body: request.postData(),
      }, harness.bindings)
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() })
    })
    await page.goto('/#agenda-title')
    await page.getByRole('button', { name: 'Masuk', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Agenda pimpinan' })).toBeVisible()
    await expect(page.getByText('Belum ada agenda pada tanggal ini.')).toBeVisible()
    await page.getByRole('button', { name: 'Tambah agenda' }).click()
    const form = page.getByRole('region', { name: 'Tambah agenda' })
    await form.getByLabel('Judul').fill('Rapat staf sintetis')
    await form.getByLabel('Lokasi').fill('Ruang awal')
    await form.getByRole('button', { name: 'Simpan agenda' }).click()

    const record = page.getByRole('article', { name: 'Rapat staf sintetis' })
    await expect(record.getByText('Ruang awal')).toBeVisible()
    await page.getByRole('button', { name: 'Minggu',exact:true }).click()
    await expect(record).toBeVisible()
    await page.getByRole('button', { name: 'Bulan',exact:true }).click()
    await expect(record).toBeVisible()
    await page.reload()
    await record.getByRole('button',{name:/Rapat staf sintetis/}).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Ubah' }).click()
    const editor = page.getByRole('region', { name: 'Ubah agenda' })
    const original = await editor.getByLabel('Mulai').inputValue()
    await editor.getByLabel('Mulai').fill(`${original.slice(0,10)}T14:00`)
    await editor.getByLabel('Selesai').fill(`${original.slice(0,10)}T15:00`)
    await editor.getByLabel('Lokasi').fill('Balai Kegiatan Utara')
    await editor.getByRole('button', { name: 'Simpan agenda' }).click()
    await expect(record.getByText('Balai Kegiatan Utara')).toBeVisible()
    await page.getByRole('button',{name:'Lihat peta agenda'}).click()
    await expect(page.getByRole('region',{name:'Peta agenda sintetis'}).getByText('Rapat staf sintetis')).toBeVisible()
    page.once('dialog', (dialog) => dialog.accept())
    await record.getByRole('button',{name:/Rapat staf sintetis/}).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Batalkan' }).click()
    await expect(record.getByText('Dibatalkan', { exact: true })).toBeVisible()
    await expect(page.getByRole('region',{name:'Peta agenda sintetis'})).toHaveCount(0)
    expect((await harness.database.prepare('SELECT status, version FROM agenda_entries').first()))
      .toEqual({ status: 'cancelled', version: 3 })
  } finally {
    await harness.runtime.dispose()
  }
})
