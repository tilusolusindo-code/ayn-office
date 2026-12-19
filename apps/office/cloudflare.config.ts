import { bindings, defineConfig, triggers } from 'cf/config'
import { postgresStagingConfig } from '../postgres-staging/worker-config.ts'
import { localDatabaseId } from '../../configs/database.ts'
import * as entrypoint from '../api/src/index.ts' with { type: 'cf-worker' }

export default process.env.AYN_OFFICE_TARGET==='postgres-staging' ? postgresStagingConfig(true) : defineConfig({
  worker: {
    name: 'ayn-office',
    entrypoint,
    compatibilityDate: '2026-12-17',
    triggers: [triggers.scheduled({ schedule: '*/10 * * * *' })],
    workersDev: false,
    previewUrls: false,
    env: {
      APP_MODE: bindings.text('development'),
      // Local simulator only; do not provision or deploy this bucket without approval.
      TASK_ATTACHMENTS: bindings.r2({ name: 'ayn-office-task-attachments-local', dev: { remote: false } }),
      DB: bindings.d1({ id: localDatabaseId }),
    },
    assets: { runWorkerFirst: ['/api', '/api/*'] },
  },
})
