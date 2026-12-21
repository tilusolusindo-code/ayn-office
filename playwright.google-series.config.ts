import {fileURLToPath} from 'node:url'
import {defineConfig,devices} from '@playwright/test'

const baseURL='http://127.0.0.1:4375'
const constrainedChromium=process.env.AYN_CALENDAR_TEST_CHROMIUM_SINGLE_PROCESS==='1'
// Opt-in marker for the spec; the default Playwright config never runs it against a normal build.
process.env.AYN_GOOGLE_SERIES_REHEARSAL='1'
export default defineConfig({
  testDir:'./tests/e2e',testMatch:'google-series-fixture.spec.ts',workers:1,
  use:{baseURL,serviceWorkers:'block',actionTimeout:10_000,launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    // Opt-in only: single-process Chromium cannot start a second browser in one run.
    args:constrainedChromium?['--single-process','--no-zygote','--disable-gpu','--disable-dev-shm-usage','--use-gl=disabled']:undefined}},
  projects:[{name:'desktop',use:devices['Desktop Chrome']},{name:'mobile',use:devices['Pixel 7']}],
  webServer:{cwd:fileURLToPath(new URL('./apps/office/',import.meta.url)),
    command:'node ./node_modules/vite/bin/vite.js --config vite.google-series.config.ts',
    env:{VITE_AYN_TEST_GOOGLE_SERIES:'1'},url:baseURL,reuseExistingServer:false},
})
