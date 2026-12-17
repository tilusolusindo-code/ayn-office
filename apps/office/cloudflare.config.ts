import { bindings, defineConfig, triggers } from 'cf/config'
import { localDatabaseId } from '../../configs/database.ts'
import * as entrypoint from '../api/src/index.ts' with { type: 'cf-worker' }

export default defineConfig({
  worker: {
    name: 'ayn-office',
    entrypoint,
    compatibilityDate: '2026-12-17',
    triggers: [triggers.scheduled({ schedule: '*/10 * * * *' })],
    workersDev: false,
    previewUrls: false,
    env: {
      APP_MODE: bindings.text('development'),
      DB: bindings.d1({ id: localDatabaseId }),
    },
    assets: { runWorkerFirst: ['/api', '/api/*'] },
  },
})
