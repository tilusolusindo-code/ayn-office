import { expect, test } from '@playwright/test'

test('halaman membaca status Hono dari Worker dan dapat memeriksa ulang', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'AYN Office' })).toBeVisible()
  await expect(page.getByRole('status')).toHaveText('Terhubung')
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow')

  const apiResponse = page.waitForResponse('**/api/v1/health')
  await page.getByRole('button', { name: 'Periksa ulang' }).click()
  expect((await apiResponse).status()).toBe(200)
  await expect(page.getByRole('status')).toHaveText('Terhubung')
})

test('halaman menampilkan gangguan API dan pulih setelah pemeriksaan ulang', async ({ page }) => {
  await page.route('**/api/v1/health', (route) => route.fulfill({ status: 503 }), { times: 1 })
  await page.goto('/')
  await expect(page.getByRole('status')).toHaveText('API tidak tersedia')
  await page.getByRole('button', { name: 'Periksa ulang' }).click()
  await expect(page.getByRole('status')).toHaveText('Terhubung')
})

test('rute privat yang belum tersedia mengembalikan JSON 404', async ({ request }) => {
  const response = await request.get('/api/v1/events/synthetic-id', {
    headers: { Accept: 'text/html' },
  })
  expect(response.status()).toBe(404)
  expect(response.headers()['content-type']).toContain('application/json')
  expect(await response.json()).toEqual({ error: { code: 'not_found' } })
})


test('rute PORA, lampiran, komentar, pengalihan dan persetujuan yang terdaftar menolak akses tanpa sesi', async ({ request }) => {
  for (const path of [
    '/api/v1/team/synthetic-mandate/tasks/9aef87a5-f9ca-48f0-a5e7-029c275e23b4/comments',
    '/api/v1/approvals/synthetic-mandate',
    '/api/v1/pora/synthetic-mandate/programs',
    '/api/v1/pora/synthetic-mandate/events',
    '/api/v1/pora/synthetic-mandate/events/9aef87a5-f9ca-48f0-a5e7-029c275e23b4/committee/divisions',
    '/api/v1/pora/synthetic-mandate/events/9aef87a5-f9ca-48f0-a5e7-029c275e23b4/committee/members',
    '/api/v1/team/synthetic-mandate/tasks/9aef87a5-f9ca-48f0-a5e7-029c275e23b4/attachments',
    '/api/v1/team/synthetic-mandate/tasks/9aef87a5-f9ca-48f0-a5e7-029c275e23b4/attachments/9aef87a5-f9ca-48f0-a5e7-029c275e23b5/download?generation=1',
    '/api/v1/team/synthetic-mandate/tasks/9aef87a5-f9ca-48f0-a5e7-029c275e23b4/transfer-options',
  ]) {
    const response = await request.get(path)
    expect(response.status()).toBe(401)
    expect(response.headers()['cache-control']).toBe('no-store')
    expect(await response.json()).toEqual({ error: { code: 'unauthorized' } })
  }
})
