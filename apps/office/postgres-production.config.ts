import { bindings, defineConfig } from 'cf/config'
import { accessTeam, productionAudience, productionHyperdrive, productionOrigin } from '../api/src/postgres-production-policy.ts'
import * as entrypoint from '../api/src/postgres-production.ts' with {type:'cf-worker'}

/** Buildable offline candidate. No routes, schedules, provider secrets or public preview. */
export function postgresProductionConfig() {
  const accountId=process.env.AYN_PRODUCTION_ACCOUNT_ID
  const id=process.env.AYN_PRODUCTION_HYPERDRIVE_ID
  const team=process.env.AYN_PRODUCTION_ACCESS_TEAM_DOMAIN
  const audience=process.env.AYN_PRODUCTION_ACCESS_AUDIENCE
  const origin=process.env.AYN_PRODUCTION_ORIGIN
  if (!accountId||!/^[a-f0-9]{32}$/.test(accountId)||!productionHyperdrive(id)||
    !accessTeam(team)||!productionAudience(audience)||!productionOrigin(origin)) {
    throw new Error('Set explicit and separate values for the PostgreSQL production build')
  }
  return defineConfig({
    accountId,
    worker:{
      name:'ayn-office-postgres-production',
      entrypoint,
      compatibilityDate:'2026-12-17',
      compatibilityFlags:['nodejs_compat'],
      workersDev:false,
      previewUrls:false,
      assets:{runWorkerFirst:true,notFoundHandling:'single-page-application'},
      env:{
        APP_MODE:bindings.text('production'),
        ENABLE_DEMO:bindings.text('false'),
        AYN_POSTGRES_PRODUCTION_ORIGIN:bindings.text(origin),
        ACCESS_TEAM_DOMAIN:bindings.text(team),
        ACCESS_AUDIENCE:bindings.text(audience),
        AYN_HYPERDRIVE:bindings.hyperdrive({id}),
        ASSETS:bindings.assets(),
      },
    },
  })
}
