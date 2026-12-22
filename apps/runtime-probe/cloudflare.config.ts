import {bindings,defineConfig} from 'cf/config'
import * as entrypoint from './index.ts' with {type:'cf-worker'}

const hyperdriveId = process.env.AYN_HYPERDRIVE_ID
if (hyperdriveId && !/^[a-f0-9]{32}$/.test(hyperdriveId)) throw new Error('Invalid staging Hyperdrive ID')

export default defineConfig({
  accountId:'13e2dfb297f8a9691e35439e594d731d',
  worker:{
    name:'ayn-office-runtime-probe',
    entrypoint,
    compatibilityDate:'2026-12-17',
    compatibilityFlags:['nodejs_compat'],
    workersDev:false,
    previewUrls:false,
    env:{
      SUPABASE_PROJECT_REF:bindings.text('nscbitmsewmixfcojaka'),
      ACCESS_TEAM_DOMAIN:bindings.text(process.env.AYN_PROBE_ACCESS_TEAM_DOMAIN??''),
      ACCESS_AUDIENCE:bindings.text(process.env.AYN_PROBE_ACCESS_AUDIENCE??''),
      SUPABASE_STORAGE_SECRET_KEY:bindings.secret(),
      ...(hyperdriveId ? {AYN_HYPERDRIVE:bindings.hyperdrive({id:hyperdriveId})} : {}),
    },
  },
})
