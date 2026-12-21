import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

async function installFixture(page:Page) {
  let signedIn=false
  await page.route('**/api/v1/auth/session',async route=>{
    if (route.request().method()==='POST') {
      signedIn=true
      return route.fulfill({status:204})
    }
    return signedIn
      ? route.fulfill({json:{email:'owner@example.invalid',mandates:[]}})
      : route.fulfill({status:401})
  })
}

async function enterOffice(page:Page) {
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.getByRole('navigation',{name:'Pintasan akun'}).getByRole('link',{name:'Profil dan pengaturan'}).click()
  await page.getByRole('button',{name:'Keamanan dan bantuan'}).click()
  await expect(page.getByRole('button',{name:'Akhiri sesi aplikasi'})).toBeVisible()
  await page.getByRole('dialog',{name:'Keamanan dan bantuan'}).getByRole('button',{name:'Tutup panel'}).click()
  await page.getByRole('button',{name:'Pemasangan aplikasi'}).click()
}

test('manifest dan ikon tersedia serta service worker aktif tanpa cache aplikasi', async ({ page, request }) => {
  await page.goto('/')
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/icons/ayn-180.png')

  const response = await request.get('/manifest.webmanifest')
  expect(response.ok()).toBe(true)
  expect(await response.json()).toMatchObject({
    lang: 'id', description: expect.stringContaining('AYN Office'),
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
  await expect(page.getByRole('button',{name:'Masuk',exact:true})).toBeVisible()
  await expect(page.getByText('Cara memasang aplikasi')).toHaveCount(0)
  expect(await page.evaluate(() => caches.keys())).toEqual([])

  const cdp = await page.context().newCDPSession(page)
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
  // Playwright uses isolated incognito contexts by default.
  expect(installabilityErrors.filter(({ errorId }) => errorId !== 'in-incognito')).toEqual([])
  await cdp.detach()
})

test('prompt menunggu klik, tidak ganda, dan hanya melaporkan terpasang setelah konfirmasi browser', async ({ page }) => {
  await installFixture(page)
  await page.goto('/')
  await expect(page.getByRole('button',{name:'Masuk',exact:true})).toBeVisible()
  await page.evaluate(() => {
    window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt() {
        document.documentElement.dataset.installPrompt = 'shown'
        return new Promise<{ outcome: 'accepted' }>((resolve) => {
          window.addEventListener('test-install-choice', () => resolve({ outcome: 'accepted' }), { once: true })
        })
      },
    }))
  })
  await expect(page.locator('html')).not.toHaveAttribute('data-install-prompt', 'shown')
  await expect(page.getByRole('button',{name:'Instal aplikasi'})).toHaveCount(0)
  await enterOffice(page)
  const installButton = page.getByRole('button', { name: 'Instal aplikasi' })
  await installButton.focus()
  await installButton.press('Enter')
  await expect(page.locator('html')).toHaveAttribute('data-install-prompt', 'shown')
  await expect(page.getByRole('button', { name: 'Menunggu pilihan browser…' })).toBeDisabled()
  await expect(page.getByText('Menunggu pilihan Anda di dialog browser…')).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('test-install-choice')))
  await expect(page.getByText('Permintaan diterima.', { exact: false })).toBeVisible()
  await expect(page.getByText('AYN Office terpasang.', { exact: true })).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
  await expect(page.getByText('AYN Office terpasang.', { exact: true })).toBeVisible()
  await expect(page.getByText('Cara memasang aplikasi')).toHaveCount(0)
})

for (const outcome of ['dismissed', 'error'] as const) {
  test(`panduan terbuka otomatis ketika prompt ${outcome}`, async ({ page }) => {
    await installFixture(page)
    await page.goto('/')
    await enterOffice(page)
    await page.evaluate((outcome) => {
      window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        async prompt() {
          if (outcome === 'error') throw new Error('Synthetic failure')
        },
        userChoice: Promise.resolve({ outcome: 'dismissed' }),
      }))
    }, outcome)
    await page.getByRole('button', { name: 'Instal aplikasi' }).click()
    await expect(page.getByText(outcome === 'error' ? 'Dialog pemasangan tidak dapat dibuka.' : 'Pemasangan dibatalkan.', { exact: false })).toBeVisible()
    await expect(page.getByText('Tambahkan ke layar utama', { exact: true })).toBeVisible()
  })
}

test('mode standalone iOS menampilkan status tanpa ajakan memasang ulang', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { get: () => true })
  })
  await installFixture(page)
  await page.goto('/')
  await enterOffice(page)
  await expect(page.getByText('AYN Office terpasang.', { exact: true })).toBeVisible()
  await expect(page.getByText('Cara memasang aplikasi')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Instal aplikasi' })).toHaveCount(0)
})

test('panduan pemasangan tampil untuk iPhone tanpa prompt instalasi', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { get: () => 'iPhone' })
    window.addEventListener('beforeinstallprompt', (event) => event.stopImmediatePropagation())
  })
  await installFixture(page)
  await page.goto('/')
  await enterOffice(page)
  await page.getByText('Cara memasang aplikasi').click()
  await expect(page.getByText('Tambahkan ke Layar Utama', { exact: true })).toBeVisible()
})



