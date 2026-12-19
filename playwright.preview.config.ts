import { defineConfig, devices } from '@playwright/test'

const baseURL='http://127.0.0.1:4173'
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE

/** Optional review of compiled assets against isolated synthetic fixtures. */
export default defineConfig({
  testDir:'./tests/e2e',
  use:{baseURL,launchOptions:{
    executablePath,
    ...(process.env.PLAYWRIGHT_SOFTWARE_WEBGL==='1'
      ? {args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader']} : {}),
  }},
  projects:[
    {name:'desktop',use:devices['Desktop Chrome']},
    {name:'mobile',use:devices['Pixel 7']},
  ],
  webServer:{
    command:'node --experimental-transform-types tests/tools/executive-preview.mjs 4173',
    env:{AYN_PREVIEW_LOOPBACK_ONLY:'1'},url:baseURL,timeout:60_000,
  },
})
