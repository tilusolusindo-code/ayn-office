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
