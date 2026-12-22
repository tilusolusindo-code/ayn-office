import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { verifyStagingBaselineArtifact } from './verify-staging-baseline-artifact.mjs'

const access = { teamDomain:'fixture-staging.cloudflareaccess.com', audience:'a'.repeat(64) }
const binding = value => ({type:'text',value})
const fixture = () => ({
  name:'ayn-office-postgres-staging',
  compatibilityDate:'2026-12-17',
  compatibilityFlags:['nodejs_compat'],
  assets:{notFoundHandling:'single-page-application',runWorkerFirst:true},
  workersDev:false,previewUrls:false,
  env:{
    APP_MODE:binding('development'),ACCESS_TEAM_DOMAIN:binding(access.teamDomain),ACCESS_AUDIENCE:binding(access.audience),
    AYN_HYPERDRIVE:{type:'hyperdrive',id:'150d76123c9341019f239602b89a05c0'},ASSETS:{type:'assets'},
    ATTACHMENT_PROVIDER:binding('supabase'),SUPABASE_PROJECT_REF:binding('nscbitmsewmixfcojaka'),
    SUPABASE_STORAGE_SECRET_KEY:{type:'secret'},
  },
  manifest:{type:'partial',mainModule:'index.js',modules:{}},
})

test('accepts the exact provider-free asset build and a separate verified Access identity, without authorizing deployment',()=>{
  assert.deepEqual(verifyStagingBaselineArtifact(fixture(),access),{status:'offline-staging-baseline-verified-not-authorized',checks:[]})
  for (const candidate of [{},{...access,audience:'b'.repeat(64)},{...access,teamDomain:'fixture-staging.cloudflareaccess.com\n'}]) {
    assert.ok(verifyStagingBaselineArtifact(fixture(),candidate).checks.includes('staging-access-evidence-mismatch'))
  }
})

test('fails closed on Cron, provider/fixture bindings, bypassable assets, unknown modules and plaintext secrets',()=>{
  for (const key of ['ENABLE_POSTGRES_STAGING_GOOGLE','ENABLE_WEB_PUSH_TRANSPORT','ENABLE_PUSH_SIMULATION','ENABLE_DEMO',
    'AYN_PUSH_HYPERDRIVE','ATTACHMENT_SCAN_TOKEN','GOOGLE_ALLOWED_CALENDAR_ID','INTEGRATION_FIXTURE_SCOPE','DB']) {
    const config = fixture()
    config.env[key] = binding('true')
    assert.ok(verifyStagingBaselineArtifact(config,access).checks.includes('unexpected-or-unsafe-bindings'))
  }
  const bad = fixture()
  bad.env.SUPABASE_STORAGE_SECRET_KEY.value = 'fixture-value-forbidden'
  bad.previewUrls = true
  bad.assets.runWorkerFirst = false
  bad.triggers = { crons:['*/10 * * * *'] }
  bad.manifest.modules = { private:'unreviewed' }
  bad.env.AYN_HYPERDRIVE.id = 'aa'.repeat(16)
  bad.env.SUPABASE_PROJECT_REF.value = 'wrong-project'
  assert.deepEqual(verifyStagingBaselineArtifact(bad,access).checks,[
    'unexpected-config-fields','unexpected-worker-or-preview-policy','assets-can-bypass-worker',
    'unexpected-module-layout','unexpected-or-unsafe-bindings','unexpected-data-target',
  ])
})

test('CLI emits only codes and never echoes inspected values or input paths',async()=>{
  const dir = await mkdtemp(join(tmpdir(),'ayn-stage-check-'))
  const marker = 'NEVER_ECHO_SYNTHETIC_MARKER'
  try {
    const path = join(dir,marker+'.json')
    const data = fixture()
    data.env.SUPABASE_STORAGE_SECRET_KEY.value = marker
    await writeFile(path,JSON.stringify(data))
    const cli = fileURLToPath(new globalThis.URL('./verify-staging-baseline-artifact.mjs',import.meta.url))
    const result = spawnSync(globalThis.process.execPath,[cli,path],{encoding:'utf8',env:{
      AYN_VERIFIED_STAGING_ACCESS_TEAM_DOMAIN:access.teamDomain,
      AYN_VERIFIED_STAGING_ACCESS_AUDIENCE:access.audience,
    }})
    assert.equal(result.status,2)
    assert.deepEqual(JSON.parse(result.stdout),{status:'blocked',checks:['unexpected-or-unsafe-bindings']})
    assert.ok(!(result.stdout+result.stderr).includes(marker))
  } finally { await rm(dir,{recursive:true,force:true}) }
})
