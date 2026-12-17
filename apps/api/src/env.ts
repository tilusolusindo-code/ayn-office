import type { D1Database } from '@cloudflare/workers-types'
import { officeDefaults } from '../../../configs/defaults'

export interface WorkerBindings {
  APP_NAME?: string
  APP_MODE?: string
  ENABLE_DEMO?: string
  ACCESS_TEAM_DOMAIN?: string
  ACCESS_AUDIENCE?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  GOOGLE_REDIRECT_URI?: string
  GOOGLE_TOKEN_KEY?: string
  DB?: D1Database
}

export function validateEnv(bindings: WorkerBindings) {
  const mode = bindings.APP_MODE
  const appName = (bindings.APP_NAME ?? officeDefaults.appName).trim()
  const demo = bindings.ENABLE_DEMO ?? 'false'

  if (mode !== 'development' && mode !== 'production') {
    throw new Error('Invalid APP_MODE')
  }
  if (appName.length === 0 || appName.length > 80) {
    throw new Error('Invalid APP_NAME')
  }
  if (demo !== 'true' && demo !== 'false') {
    throw new Error('Invalid ENABLE_DEMO')
  }
  if (mode === 'production' && demo === 'true') {
    throw new Error('Demo requires development mode')
  }

  return { mode, appName, demoEnabled: demo === 'true' }
}
