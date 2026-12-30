import {bindings,defineConfig} from 'cf/config'
import {POSTGRES_STAGING_ORIGIN} from '../api/src/postgres-staging-origin.ts'
import {validGoogleCalendarPin} from '../api/src/google/calendar-pin.ts'
import {validStagingPushBuildWindow} from '../api/src/push/uat-window.ts'
import * as entrypoint from '../api/src/postgres-staging.ts' with {type:'cf-worker'}

export function postgresStagingConfig(withOfficeAssets = false) {
  const id = process.env.AYN_STAGING_HYPERDRIVE_ID
  const team = process.env.AYN_STAGING_ACCESS_TEAM_DOMAIN
  const audience = process.env.AYN_STAGING_ACCESS_AUDIENCE
  if (!id || !/^[a-f0-9]{32}$/.test(id) || id==='62a2c0b759734c7c8bb42d648a3f8228' ||
      !team || !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) ||
      !audience || !/^[a-f0-9]{64}$/.test(audience) ||
      audience==='7e89f4eaf4f1d5a7d720cc73761212b98c362bc7ff3c53b8038948927cdea40a') {
    throw new Error('Set separate staging Hyperdrive and Cloudflare Access bindings')
  }

  const pushId = process.env.AYN_STAGING_PUSH_HYPERDRIVE_ID
  const pushSimulation = process.env.AYN_STAGING_PUSH_SIMULATION === 'true'
  const browserPush = process.env.AYN_STAGING_WEB_PUSH === 'true'
  const v33 = process.env.AYN_STAGING_V33 === 'true'
  const gisGeometry = process.env.AYN_STAGING_GIS_GEOMETRY === 'true'
  const gisGeometryIngest = process.env.AYN_STAGING_GIS_GEOMETRY_INGEST === 'true'
  const gisRegistryWrite = process.env.AYN_STAGING_GIS_REGISTRY_WRITE === 'true'
  const passiveGateway = process.env.AYN_STAGING_PASSIVE_GATEWAY === 'true'
  const gisObservations = process.env.AYN_STAGING_GIS_OBSERVATIONS === 'true'
  const campaignLocationBinding = process.env.AYN_STAGING_CAMPAIGN_LOCATION_BINDING === 'true'
  if ((gisObservations||campaignLocationBinding)&&!v33) throw new Error('Operator GIS/Campaign writes require the explicit V3.3 staging profile')
  if (gisGeometry&&!v33) throw new Error('GIS Geometry requires the explicit V3.3 staging profile')
  if (gisGeometryIngest&&(!gisGeometry||!v33)) throw new Error('GIS Geometry ingest requires the explicit GIS Geometry and V3.3 staging profiles')
  if (gisRegistryWrite&&(!gisGeometry||!v33)) throw new Error('GIS Registry write requires the explicit GIS Geometry and V3.3 staging profiles')
  const google = process.env.AYN_STAGING_GOOGLE_CALENDAR === 'true'
  const googleCalendarId = process.env.AYN_STAGING_GOOGLE_CALENDAR_ID
  if (google && !validGoogleCalendarPin(googleCalendarId)) {
    throw new Error('Staging Google Calendar requires the exact ID of a dedicated secondary UAT calendar')
  }
  const pushStarts=process.env.AYN_STAGING_PUSH_UAT_START_AT
  const pushEnds=process.env.AYN_STAGING_PUSH_UAT_END_AT
  if (browserPush) {
    if (!pushSimulation) throw new Error('Staging Web Push requires the isolated synthetic Push runner')
    if (!pushStarts||!pushEnds||!validStagingPushBuildWindow(pushStarts,pushEnds)) {
      throw new Error('Staging Web Push requires a bounded UTC UAT window of at most one hour')
    }
  }
  if ((pushId && (!/^[a-f0-9]{32}$/.test(pushId) || pushId===id || pushId==='62a2c0b759734c7c8bb42d648a3f8228')) ||
      (pushSimulation && !pushId)) {
    throw new Error('Push simulation needs a separate staging-only Hyperdrive role')
  }

  return defineConfig({
    accountId:'13e2dfb297f8a9691e35439e594d731d',
    worker:{
      name:'ayn-office-postgres-staging',
      entrypoint,
      compatibilityDate:'2026-12-17',
      compatibilityFlags:['nodejs_compat'],
      workersDev:false,
      previewUrls:false,
      ...(withOfficeAssets ? {assets:{runWorkerFirst:true,notFoundHandling:'single-page-application' as const}} : {}),
      env:{
        APP_MODE:bindings.text('development'),
        ACCESS_TEAM_DOMAIN:bindings.text(team),
        ACCESS_AUDIENCE:bindings.text(audience),
        AYN_HYPERDRIVE:bindings.hyperdrive({id}),
        ...(withOfficeAssets ? {ASSETS:bindings.assets()} : {}),
        ...(pushSimulation && pushId ? {
          ENABLE_DEMO:bindings.text('true'),
          ENABLE_PUSH_SIMULATION:bindings.text('true'),
          AYN_PUSH_HYPERDRIVE:bindings.hyperdrive({id:pushId}),
        } : {}),
        ...(v33 ? {ENABLE_POSTGRES_STAGING_V33:bindings.text('true')} : {}),
        ...(gisGeometry ? {ENABLE_POSTGRES_STAGING_GIS_GEOMETRY:bindings.text('true')} : {}),
        ...(gisGeometryIngest ? {ENABLE_POSTGRES_STAGING_GIS_GEOMETRY_INGEST:bindings.text('true')} : {}),
        ...(gisRegistryWrite ? {ENABLE_POSTGRES_STAGING_GIS_REGISTRY_WRITE:bindings.text('true')} : {}),
        ...(passiveGateway ? {ENABLE_PASSIVE_ARCHIVE_GATEWAY:bindings.text('true')} : {}),
        ...(gisObservations ? {ENABLE_POSTGRES_STAGING_GIS_OBSERVATIONS:bindings.text('true')} : {}),
        ...(campaignLocationBinding ? {ENABLE_POSTGRES_STAGING_CAMPAIGN_LOCATION_BINDING:bindings.text('true')} : {}),
        ...(google && googleCalendarId ? {
          ENABLE_POSTGRES_STAGING_GOOGLE:bindings.text('true'),
          GOOGLE_ALLOWED_CALENDAR_ID:bindings.text(googleCalendarId),
          GOOGLE_REDIRECT_URI:bindings.text(new URL('/',POSTGRES_STAGING_ORIGIN).href),
          GOOGLE_CLIENT_ID:bindings.secret(),
          GOOGLE_CLIENT_SECRET:bindings.secret(),
          GOOGLE_TOKEN_KEY:bindings.secret(),
        } : {}),
        ...(browserPush && pushStarts && pushEnds ? {
          ENABLE_WEB_PUSH_TRANSPORT:bindings.text('true'),
          AYN_PUSH_UAT_ORIGIN:bindings.text(POSTGRES_STAGING_ORIGIN),
          AYN_PUSH_UAT_START_AT:bindings.text(pushStarts),
          AYN_PUSH_UAT_END_AT:bindings.text(pushEnds),
          WEB_PUSH_VAPID_SUBJECT:bindings.secret(),
          WEB_PUSH_VAPID_PUBLIC_KEY:bindings.secret(),
          WEB_PUSH_VAPID_PRIVATE_KEY:bindings.secret(),
        } : {}),
        ATTACHMENT_PROVIDER:bindings.text('supabase'),
        SUPABASE_PROJECT_REF:bindings.text('nscbitmsewmixfcojaka'),
        SUPABASE_STORAGE_SECRET_KEY:bindings.secret(),
      },
    },
  })
}
