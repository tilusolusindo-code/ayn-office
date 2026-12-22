import assert from 'node:assert/strict'
import test from 'node:test'
import { verifyProductionArtifact } from './verify-production-artifact.mjs'

const cfg={
  name:'ayn-office-postgres-production',workersDev:false,previewUrls:false,compatibilityDate:'2026-12-17',compatibilityFlags:['nodejs_compat'],
  assets:{runWorkerFirst:true,notFoundHandling:'single-page-application'},
  env:{APP_MODE:{type:'text',value:'production'},ENABLE_DEMO:{type:'text',value:'false'},
    AYN_POSTGRES_PRODUCTION_ORIGIN:{type:'text',value:'https://office.example.invalid'},ACCESS_TEAM_DOMAIN:{type:'text',value:'office-test.cloudflareaccess.com'},
    ACCESS_AUDIENCE:{type:'text',value:'3'.padStart(64,'0')},AYN_HYPERDRIVE:{type:'hyperdrive',id:'2'.repeat(32)},ASSETS:{type:'assets'}},
  manifest:{mainModule:'index.js',type:'partial',modules:{}},
}
const pwa={start_url:'/',scope:'/',display:'standalone',icons:[{src:'/icons/ayn-192.png'}]}
const csp="default-src 'self'; script-src 'self'; style-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
const h="/*\n  X-Robots-Tag: noindex, nofollow\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Content-Security-Policy: "+csp+"\n\n/sw.js\n  Cache-Control: no-cache\n"

test('fixture check never grants production authorization',()=>{
  assert.deepEqual(verifyProductionArtifact(cfg,pwa,h),{status:'fixture-artifact-verified-not-authorized',checks:[]})
})
test('blocks routes, cron, fallback assets and unexpected provider bindings',()=>{
  for(const [c,key] of [
    [{...cfg,routes:[{pattern:'office.example.invalid'}]},'unexpected-config-fields'],
    [{...cfg,triggers:{crons:['* * * * *']}},'unexpected-config-fields'],
    [{...cfg,workersDev:true},'public-host-or-preview'],
    [{...cfg,assets:{...cfg.assets,runWorkerFirst:['/api/*']}},'assets-bypass-worker'],
    [{...cfg,env:{...cfg.env,GOOGLE_CLIENT_SECRET:{type:'secret'}}},'unexpected-runtime-binding'],
  ]) {
    const r=verifyProductionArtifact(c,pwa,h)
    assert.equal(r.status,'blocked')
    assert.ok(r.checks.includes(key))
  }
})
test('blocks demo, nonfixture values, weak headers and external PWA assets',()=>{
  const cases=[
    [{...cfg,env:{...cfg.env,ENABLE_DEMO:{type:'text',value:'true'}}},pwa,h,'development-enabled'],
    [{...cfg,env:{...cfg.env,ACCESS_AUDIENCE:{type:'text',value:'4'.repeat(64)}}},pwa,h,'fixture-scope-mismatch'],
    [cfg,pwa,h.replace("object-src 'none'","object-src *"),'content-security-policy-drift'],
    [cfg,pwa,h.replace('Cache-Control: no-cache','Cache-Control: public'),'static-safety-header-missing'],
    [cfg,{...pwa,icons:[{src:'https://test.example.invalid/icon.png'}]},h,'pwa-outside-private-scope'],
  ]
  for(const [c,p,headers,key] of cases){
    const r=verifyProductionArtifact(c,p,headers)
    assert.equal(r.status,'blocked')
    assert.ok(r.checks.includes(key))
  }
})
