import { defineConfig, devices } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4173'
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE

export default defineConfig({
  testDir: './tests/e2e',
  use: {
    baseURL,
    launchOptions: { executablePath },
  },
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'] },
    { name: 'mobile', use: devices['Pixel 7'] },
  ],
  webServer: {
    command: 'pnpm dev -- --host 127.0.0.1 --port 4173 --strictPort',
    url: `${baseURL}/api/v1/health`,
  },
})
