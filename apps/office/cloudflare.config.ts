import { bindings, defineConfig, triggers } from 'cf/config'
import { localDatabaseId } from '../../configs/database.ts'
import * as entrypoint from '../api/src/index.ts' with { type: 'cf-worker' }

const target = process.env.AYN_OFFICE_TARGET
if (target !== undefined && !['postgres-staging','postgres-production'].includes(target)) {
  throw new Error('Unknown AYN_OFFICE_TARGET; refusing local database fallback')
}
// Keep inactive profiles out of Vite's config dependencies. The Cloudflare
// plugin blocks those files from runtime loading, including shared UAT helpers.
export default target==='postgres-staging' ? (await import('../postgres-staging/worker-config.ts')).postgresStagingConfig(true) :
  target==='postgres-production' ? (await import('./postgres-production.config.ts')).postgresProductionConfig() : defineConfig({
  worker: {
    name: 'ayn-office',
    entrypoint,
    compatibilityDate: '2026-12-17',
    compatibilityFlags: ['nodejs_compat'],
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
