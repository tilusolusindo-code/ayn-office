import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import process from 'node:process'
import console from 'node:console'
import { pathToFileURL } from 'node:url'

const expected = ['ACCESS_AUDIENCE','ACCESS_TEAM_DOMAIN','APP_MODE','ASSETS','AYN_HYPERDRIVE','AYN_POSTGRES_PRODUCTION_ORIGIN','ENABLE_DEMO']
const configKeys = ['assets','compatibilityDate','compatibilityFlags','env','manifest','name','previewUrls','workersDev']
const keys = (object) => object&&typeof object==='object'&&!Array.isArray(object)?Object.keys(object).sort().join(','):''
const typed=(env,key,type,shape)=>env?.[key]?.type===type&&keys(env[key])===shape

/** Offline and fixture-only. It deliberately cannot authorize a real deployment. */
export function verifyProductionArtifact(config,manifest,headers) {
  const missing=[]
  const env=config?.env
  if(keys(config)!==configKeys.join(','))missing.push('unexpected-config-fields')
  if(config?.name!=='ayn-office-postgres-production'||config?.workersDev!==false||config?.previewUrls!==false)missing.push('public-host-or-preview')
  if(config?.assets?.runWorkerFirst!==true||config?.assets?.notFoundHandling!=='single-page-application'||keys(config?.assets)!=='notFoundHandling,runWorkerFirst')missing.push('assets-bypass-worker')
  if(keys(env)!==expected.join(',')||!typed(env,'ASSETS','assets','type')||!typed(env,'AYN_HYPERDRIVE','hyperdrive','id,type')||
    expected.filter(k=>k!=='ASSETS'&&k!=='AYN_HYPERDRIVE').some(k=>!typed(env,k,'text','type,value')))missing.push('unexpected-runtime-binding')
  if(env?.APP_MODE?.value!=='production'||env?.ENABLE_DEMO?.value!=='false')missing.push('development-enabled')
  if(env?.AYN_POSTGRES_PRODUCTION_ORIGIN?.value!=='https://office.example.invalid'||
    env?.ACCESS_TEAM_DOMAIN?.value!=='office-test.cloudflareaccess.com'||
    env?.ACCESS_AUDIENCE?.value!=='3'.padStart(64,'0')||env?.AYN_HYPERDRIVE?.id!=='2'.repeat(32))missing.push('fixture-scope-mismatch')
  if(config?.manifest?.mainModule!=='index.js'||keys(config?.manifest)!=='mainModule,modules,type'||
    config?.manifest?.type!=='partial'||!config?.manifest?.modules||Array.isArray(config.manifest.modules)||
    typeof config.manifest.modules!=='object'||keys(config.manifest.modules)!=='')missing.push('unexpected-worker-module-layout')
  if(typeof config?.compatibilityDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(config.compatibilityDate)||
    !Array.isArray(config.compatibilityFlags)||config.compatibilityFlags.join(',')!=='nodejs_compat')missing.push('unexpected-compatibility')
  if(manifest?.start_url!=='/'||manifest?.scope!=='/'||manifest?.display!=='standalone'||!Array.isArray(manifest?.icons)||!manifest.icons.length||
    manifest.icons.some(icon=>!/^\/icons\/[a-z0-9-]+\.png$/.test(icon?.src??'')))missing.push('pwa-outside-private-scope')
  const normalized=typeof headers==='string'?headers.replace(/\r\n/g,'\n'):''
  const sections=normalized.trim().split(/\n\s*\n/)
  const [root,sw]=sections
  if(sections.length!==2||!root?.startsWith('/*\n')||!sw?.startsWith('/sw.js\n')||
    !/^\s+Cache-Control: no-cache\s*$/im.test(sw)||
    !/^\s+X-Robots-Tag: noindex, nofollow\s*$/im.test(root)||
    !/^\s+X-Content-Type-Options: nosniff\s*$/im.test(root)||
    !/^\s+Referrer-Policy: no-referrer\s*$/im.test(root))missing.push('static-safety-header-missing')
  const csp=root?.match(/^\s+Content-Security-Policy:\s*(.+)$/im)?.[1]??''
  const directives=csp.split(';').map(s=>s.trim())
  const safe=["default-src 'self'","script-src 'self'","style-src 'self'","worker-src 'self'","manifest-src 'self'","object-src 'none'","base-uri 'none'","frame-ancestors 'none'","form-action 'self'"]
  if(directives.length!==safe.length||!safe.every(x=>directives.includes(x)))missing.push('content-security-policy-drift')
  return {status:missing.length?'blocked':'fixture-artifact-verified-not-authorized',checks:missing}
}

async function main() {
  if(process.argv.length!==3){console.error('Usage: node tools/release/verify-production-artifact.mjs <fixture-build-directory>');return 2}
  const root=resolve(process.argv[2])
  try {
    const [cfg,m,h]=await Promise.all(['worker.config.json','assets/manifest.webmanifest','assets/_headers'].map(p=>readFile(resolve(root,p),'utf8')))
    const r=verifyProductionArtifact(JSON.parse(cfg),JSON.parse(m),h)
    console.log(JSON.stringify(r))
    return r.checks.length?2:0
  } catch {
    console.error(JSON.stringify({status:'blocked',checks:['missing-or-invalid-artifact']}))
    return 2
  }
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)process.exitCode=await main()
