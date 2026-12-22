import {fileURLToPath} from 'node:url'
import {defineConfig,devices} from '@playwright/test'

const baseURL='http://127.0.0.1:4374'
export default defineConfig({
  testDir:'./tests/e2e',testMatch:'approval-task-fixture.spec.ts',workers:1,
  use:{baseURL,launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    args:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?['--single-process','--no-zygote','--disable-gpu','--disable-dev-shm-usage','--use-gl=disabled']:undefined}},
  projects:[{name:'desktop',use:devices['Desktop Chrome']},{name:'mobile',use:devices['Pixel 7']}],
  webServer:{cwd:fileURLToPath(new URL('./apps/office/',import.meta.url)),
    command:'node ./node_modules/vite/bin/vite.js --config vite.approval-rehearsal.config.ts',
    env:{VITE_AYN_TEST_APPROVAL_FOLLOW_UP:'1'},url:baseURL,reuseExistingServer:false},
})
