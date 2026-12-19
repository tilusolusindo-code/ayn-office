import {bindings,defineConfig} from 'cf/config'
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
        ATTACHMENT_PROVIDER:bindings.text('supabase'),
        SUPABASE_PROJECT_REF:bindings.text('nscbitmsewmixfcojaka'),
        SUPABASE_STORAGE_SECRET_KEY:bindings.secret(),
      },
    },
  })
}
