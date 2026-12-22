import { bindings,defineConfig } from 'cf/config'
import * as entrypoint from './index.ts' with {type:'cf-worker'}

export default defineConfig({
  worker:{
    name:'ayn-office-public-web-demo',
    entrypoint,
    compatibilityDate:'2026-12-17',
    workersDev:false,
    previewUrls:false,
    env:{PUBLIC_WEB_MODE:bindings.text('demo')},
  },
})
