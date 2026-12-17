import { bindings, defineConfig } from 'cf/config'
import * as entrypoint from '../api/src/index.ts' with { type: 'cf-worker' }

export default defineConfig({
  worker: {
    name: 'ayn-office',
    entrypoint,
    compatibilityDate: '2026-12-17',
    workersDev: false,
    previewUrls: false,
    env: {
      APP_MODE: bindings.text('development'),
    },
    assets: { runWorkerFirst: ['/api', '/api/*'] },
  },
})
