import type { D1Database } from '@cloudflare/workers-types'
import { officeDefaults } from '../../../configs/defaults'

// Worker attachment storage contract.
export interface AttachmentBucket {
  put(key: string, bytes: ArrayBuffer): Promise<unknown>
  get(key: string): Promise<{ size: number; arrayBuffer(): Promise<ArrayBuffer> } | null>
  delete(key: string): Promise<unknown>
}

export interface WorkerBindings {
  APP_NAME?: string
  APP_MODE?: string
  ENABLE_DEMO?: string
  ENABLE_PUSH_SIMULATION?: string
  ENABLE_WEB_PUSH_TRANSPORT?: string
  AYN_PUSH_UAT_ORIGIN?: string
  AYN_PUSH_UAT_START_AT?: string
  AYN_PUSH_UAT_END_AT?: string
  WEB_PUSH_VAPID_SUBJECT?: string
  WEB_PUSH_VAPID_PUBLIC_KEY?: string
  WEB_PUSH_VAPID_PRIVATE_KEY?: string
  ACCESS_TEAM_DOMAIN?: string
  ACCESS_AUDIENCE?: string
  ENABLE_POSTGRES_STAGING_GOOGLE?: string
  ENABLE_POSTGRES_STAGING_V33?: string
  ENABLE_PASSIVE_ARCHIVE_GATEWAY?: string
  ENABLE_POSTGRES_STAGING_APPROVAL_FOLLOW_UP?: string
  ENABLE_POSTGRES_STAGING_GIS_OBSERVATIONS?: string
  ENABLE_POSTGRES_STAGING_GIS_GEOMETRY?: string
  ENABLE_POSTGRES_STAGING_GIS_GEOMETRY_INGEST?: string
  ENABLE_POSTGRES_STAGING_GIS_REGISTRY_WRITE?: string
  ENABLE_POSTGRES_STAGING_CAMPAIGN_LOCATION_BINDING?: string
  GOOGLE_ALLOWED_CALENDAR_ID?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  GOOGLE_REDIRECT_URI?: string
  GOOGLE_TOKEN_KEY?: string
  ATTACHMENT_PROVIDER?: string
  SUPABASE_PROJECT_REF?: string
  SUPABASE_STORAGE_SECRET_KEY?: string
  SUPABASE_STORAGE_SERVICE_ROLE_KEY?: string
  TASK_ATTACHMENTS?: AttachmentBucket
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
