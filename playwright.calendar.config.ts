import { defineConfig, devices } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4380'
const constrainedChromium = process.env.AYN_CALENDAR_TEST_CHROMIUM_SINGLE_PROCESS === '1'

export default defineConfig({
  testDir: './tests/e2e',
  // Non-.spec filename keeps this opt-in build-assets suite out of default Playwright runs.
  testMatch: '**/google-preview-wib.browser.ts',
  workers: 1,
  use: {
    baseURL,
    serviceWorkers: 'block',
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
      ...(constrainedChromium
        ? { args: ['--single-process', '--no-zygote', '--disable-gpu', '--disable-dev-shm-usage', '--use-gl=disabled'] }
        : {}),
    },
  },
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'] },
    { name: 'mobile', use: devices['Pixel 7'] },
  ],
  webServer: {
    command: 'node tests/tools/calendar-static-preview.mjs',
    url: baseURL,
    reuseExistingServer: false,
    timeout: 15_000,
  },
})
