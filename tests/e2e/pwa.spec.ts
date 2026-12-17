import { expect, test } from '@playwright/test'

test('manifest dan ikon tersedia serta service worker aktif tanpa cache aplikasi', async ({ page, request }) => {
  await page.goto('/')
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/icons/ayn-180.png')

  const response = await request.get('/manifest.webmanifest')
  expect(response.ok()).toBe(true)
  expect(await response.json()).toMatchObject({
    id: '/', start_url: '/', scope: '/', display: 'standalone',
    icons: [
      { src: '/icons/ayn-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/ayn-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
    ],
  })

  for (const size of [180, 192, 512]) {
    const icon = await request.get(`/icons/ayn-${size}.png`)
    expect(icon.ok()).toBe(true)
    expect(icon.headers()['content-type']).toContain('image/png')
    const png = await icon.body()
    expect(png.readUInt32BE(16)).toBe(size)
    expect(png.readUInt32BE(20)).toBe(size)
  }

  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL))
    .toBe(new URL('/sw.js', page.url()).href)
  await expect(page.getByRole('status')).toHaveText('Terhubung')
  expect(await page.evaluate(() => caches.keys())).toEqual([])

  const cdp = await page.context().newCDPSession(page)
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
  // Playwright uses isolated incognito contexts by default.
  expect(installabilityErrors.filter(({ errorId }) => errorId !== 'in-incognito')).toEqual([])
  await cdp.detach()
})

test('tombol instalasi memanggil prompt browser saat tersedia', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('status')).toHaveText('Terhubung')
  await page.evaluate(() => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      async prompt() {
        document.documentElement.dataset.installPrompt = 'shown'
        return { outcome: 'accepted' }
      },
    })
    window.dispatchEvent(event)
  })
  await page.getByRole('button', { name: 'Instal aplikasi' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-install-prompt', 'shown')
  await expect(page.getByRole('button', { name: 'Instal aplikasi' })).toHaveCount(0)
})

test('panduan pemasangan tampil untuk iPhone tanpa prompt instalasi', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { get: () => 'iPhone' })
    window.addEventListener('beforeinstallprompt', (event) => event.stopImmediatePropagation())
  })
  await page.goto('/')
  await page.getByText('Cara memasang aplikasi').click()
  await expect(page.getByText('Tambahkan ke Layar Utama', { exact: true })).toBeVisible()
})
