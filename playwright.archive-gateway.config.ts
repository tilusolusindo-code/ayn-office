import {fileURLToPath} from 'node:url'
import {defineConfig,devices} from '@playwright/test'

const baseURL='http://127.0.0.1:4375'
export default defineConfig({
  testDir:'./tests/e2e',testMatch:'archive-attachments-gateway.spec.ts',workers:1,
  use:{baseURL,launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    // A system Chrome (headless container) crashes between tests under --single-process, so it is not used here.
    args:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?['--disable-gpu','--disable-dev-shm-usage','--use-gl=disabled']:undefined}},
  projects:[{name:'desktop',use:devices['Desktop Chrome']},{name:'mobile',use:devices['Pixel 7']}],
  webServer:{cwd:fileURLToPath(new URL('./apps/office/',import.meta.url)),
    command:'node ./node_modules/vite/bin/vite.js --config vite.archive-gateway.config.ts',
    url:baseURL+'/archive-gateway-harness.html',reuseExistingServer:false},
})
