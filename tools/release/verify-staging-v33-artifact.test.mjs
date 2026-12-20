import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import process from 'node:process'
import { fileURLToPath,URL } from 'node:url'
import { verifyStagingBaselineArtifact } from './verify-staging-baseline-artifact.mjs'
import { stagingV33MigrationNames, verifyStagingV33Artifact } from './verify-staging-v33-artifact.mjs'

const access={teamDomain:'fixture-staging.cloudflareaccess.com',audience:'a'.repeat(64)}
const text=value=>({type:'text',value})
const flag='ENABLE_POSTGRES_STAGING_V33'
const config=()=>({
  name:'ayn-office-postgres-staging',compatibilityDate:'2026-12-17',compatibilityFlags:['nodejs_compat'],
  workersDev:false,previewUrls:false,assets:{notFoundHandling:'single-page-application',runWorkerFirst:true},
  manifest:{type:'partial',mainModule:'index.js',modules:{}},
  env:{
    ASSETS:{type:'assets'},AYN_HYPERDRIVE:{type:'hyperdrive',id:'150d76123c9341019f239602b89a05c0'},
    APP_MODE:text('development'),ATTACHMENT_PROVIDER:text('supabase'),SUPABASE_PROJECT_REF:text('nscbitmsewmixfcojaka'),
    SUPABASE_STORAGE_SECRET_KEY:{type:'secret'},ACCESS_AUDIENCE:text(access.audience),ACCESS_TEAM_DOMAIN:text(access.teamDomain),
    [flag]:text('true'),
  },
})
const source={
  sourceCommit:'e'.repeat(40),
  migrations:Object.fromEntries(stagingV33MigrationNames.map((name,i)=>[name,(i+1).toString(16).repeat(64)])),
}
const isoNow='2026-12-20T08:00:00.000Z'
const now=Date.parse(isoNow)
const receipt=()=>({
  version:7,sourceCommit:source.sourceCommit,observedAt:isoNow,migrations:{...source.migrations},
  migrationOrder:[...stagingV33MigrationNames],
  target:{
    environment:'private-staging',worker:'ayn-office-postgres-staging',hyperdriveId:'150d76123c9341019f239602b89a05c0',
    supabaseProject:'nscbitmsewmixfcojaka',grantRole:'ayn_staging_iam_agenda',
    runtimeSessionUser:'ayn_app_staging',runtimeEffectiveUser:'ayn_app_staging',
  },
  controls:{catalogProbeReadOnly:true,noProductionChanges:true,noHistoricalOrRealDataImport:true,noRoleEscalation:true,cashClassificationPublishDisabled:true,gisCatalogObservationCaptureDisabled:true,campaignEntryCatalogBindingDisabled:true},
  capabilities:{campaignRegister:true,annualCashClassification:true,gisCatalogActivityCounts:true,annualAgendaLifecycle:true,
    campaignSourceLinks:true,annualAgendaDownloadAudit:true,annualCashClassificationPreview:true,campaignPlanSupersession:true,gisCatalogObservationSchemaAndGrants:true,campaignEntryCatalogBindingSchemaAndGrants:true,poraReportFinalizationSeal:true},
})
const verify=(candidate=config(),data=receipt(),trustedSource=source)=>verifyStagingV33Artifact(candidate,access,trustedSource,data,now)

test('baseline continues to deny V33; a names-and-checksums receipt only permits an offline metadata match',()=>{
  assert.ok(verifyStagingBaselineArtifact(config(),access).checks.includes('unexpected-or-unsafe-bindings'))
  assert.deepEqual(verify(),{status:'offline-v33-staging-receipt-matches-not-authorized',checks:[]})
  for(const badFlag of [undefined,text('false'),text(true),{...text('true'),other:1}]) {
    const invalid=config()
    invalid.env[flag]=badFlag
    assert.ok(verify(invalid).checks.includes('v33-explicit-staging-flag-required'))
  }
})

test('optional V33 mode still rejects provider/fixture/preview/Cron drift and wrong target or app role',()=>{
  for(const unsafe of ['ENABLE_POSTGRES_STAGING_GOOGLE','ENABLE_WEB_PUSH_TRANSPORT','ENABLE_DEMO','ENABLE_PUSH_SIMULATION',
    'ATTACHMENT_SCANNER','AYN_PUSH_HYPERDRIVE','CAMPAIGN_FIXTURES','DB']) {
    const bad=config()
    bad.env[unsafe]=text('true')
    assert.ok(verify(bad).checks.includes('unexpected-or-unsafe-bindings'))
  }
  assert.ok(verify({...config(),triggers:{crons:['* * * * *']},previewUrls:true}).checks.includes('unexpected-config-fields'))
  const good=receipt()
  for(const badTarget of [{environment:'production'},{grantRole:'postgres'},{hyperdriveId:'a'.repeat(32)},{supabaseProject:'other'}]) {
    assert.ok(verify(config(),{...good,target:{...good.target,...badTarget}}).checks.includes('migration-target-or-role-mismatch'))
  }
})

test('requires separately recorded authenticated and effective PostgreSQL identities',()=>{
  const data=receipt()
  const unbound={...data.target}
  delete unbound.runtimeSessionUser
  delete unbound.runtimeEffectiveUser
  assert.ok(verify(config(),{...data,target:unbound}).checks.includes('migration-target-or-role-mismatch'))
  for(const [session,effective] of [
    ['postgres','ayn_app_staging'],
    ['ayn_app_staging','ayn_staging_iam_agenda'],
    ['ayn_push_staging_login','ayn_push_staging_login'],
    ['ayn_staging_iam_agenda','ayn_staging_iam_agenda'],
  ]) {
    assert.deepEqual(verify(config(),{...data,target:{...data.target,runtimeSessionUser:session,runtimeEffectiveUser:effective}}),{
      status:'blocked',checks:['migration-target-or-role-mismatch'],
    })
  }
})

test('rejects forged variants, stale receipts, replaced SQL checksums, missing filenames and absent capabilities',()=>{
  const base=receipt()
  const [first]=stagingV33MigrationNames
  const hashes={...base.migrations}
  delete hashes[first]
  for(const [changes,reason] of [
    [{dataDump:'never-read-contents'},'invalid-migration-receipt'],
    [{version:1},'invalid-migration-receipt'],
    [{version:2},'invalid-migration-receipt'],
    [{migrationOrder:[...base.migrationOrder].reverse()},'migration-order-mismatch'],
    [{migrationOrder:base.migrationOrder.slice(0,-1)},'migration-order-mismatch'],
    [{migrationOrder:[...base.migrationOrder,'0046_unreviewed.sql']},'migration-order-mismatch'],
    [{observedAt:'2026-12-19T07:59:59.999Z'},'migration-receipt-stale-or-invalid'],
    [{observedAt:'2026-12-20T08:00:00.001Z'},'migration-receipt-stale-or-invalid'],
    [{sourceCommit:'b'.repeat(40)},'migration-source-commit-mismatch'],
    [{migrations:{...base.migrations,[first]:'f'.repeat(64)}},'migration-source-checksum-mismatch'],
    [{migrations:hashes},'migration-source-checksum-mismatch'],
    [{migrations:{...base.migrations,'0045_unreviewed.sql':'f'.repeat(64)}},'migration-source-checksum-mismatch'],
    [{capabilities:{...base.capabilities,gisCatalogActivityCounts:false}},'capability-or-safety-evidence-incomplete'],
    [{controls:{...base.controls,noHistoricalOrRealDataImport:false}},'capability-or-safety-evidence-incomplete'],
    [{controls:{...base.controls,cashClassificationPublishDisabled:false}},'capability-or-safety-evidence-incomplete'],
    [{capabilities:{...base.capabilities,annualCashClassificationPreview:false}},'capability-or-safety-evidence-incomplete'],
    [{capabilities:{...base.capabilities,annualAgendaDownloadAudit:false}},'capability-or-safety-evidence-incomplete'],
    [{capabilities:{...base.capabilities,campaignPlanSupersession:false}},'capability-or-safety-evidence-incomplete'],
    [{capabilities:{...base.capabilities,gisCatalogObservationSchemaAndGrants:false}},'capability-or-safety-evidence-incomplete'],
    [{controls:{...base.controls,gisCatalogObservationCaptureDisabled:false}},'capability-or-safety-evidence-incomplete'],
    [{capabilities:{...base.capabilities,campaignEntryCatalogBindingSchemaAndGrants:false}},'capability-or-safety-evidence-incomplete'],
    [{controls:{...base.controls,campaignEntryCatalogBindingDisabled:false}},'capability-or-safety-evidence-incomplete'],
    [{version:4},'invalid-migration-receipt'],
    [{version:5},'invalid-migration-receipt'],
    [{version:6},'invalid-migration-receipt'],
    [{capabilities:{...base.capabilities,poraReportFinalizationSeal:false}},'capability-or-safety-evidence-incomplete'],
    [{capabilities:{...base.capabilities,campaignSourceLinks:false}},'capability-or-safety-evidence-incomplete'],
    [{capabilities:{...base.capabilities,cashProofVerified:true}},'capability-or-safety-evidence-incomplete'],
  ]) assert.ok(verify(config(),{...base,...changes}).checks.includes(reason),reason)
  assert.ok(verify(config(),base,{}).checks.includes('migration-source-commit-mismatch'))
})

test('CLI hashes exact checked-in migration bytes, rejects a changed receipt and prints no supplied metadata',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'ayn-v33-check-'))
  try {
    const migrationRoot=fileURLToPath(new URL('../../database/postgres/',import.meta.url))
    const migrations=Object.fromEntries(await Promise.all(stagingV33MigrationNames.map(async name=>[
      name,createHash('sha256').update(await readFile(join(migrationRoot,name))).digest('hex'),
    ])))
    const cli=fileURLToPath(new URL('./verify-staging-v33-artifact.mjs',import.meta.url))
    const configFile=join(dir,'config.json'), receiptFile=join(dir,'receipt.json')
    await writeFile(configFile,JSON.stringify(config()))
    const attestation={...receipt(),migrations,observedAt:new Date(Date.now()-1000).toISOString()}
    await writeFile(receiptFile,JSON.stringify(attestation))
    const run=()=>spawnSync(process.execPath,[cli,configFile,migrationRoot,receiptFile],{encoding:'utf8',env:{
      AYN_VERIFIED_STAGING_ACCESS_TEAM_DOMAIN:access.teamDomain,
      AYN_VERIFIED_STAGING_ACCESS_AUDIENCE:access.audience,
      AYN_VERIFIED_V33_SOURCE_COMMIT:source.sourceCommit,
    }})
    const accepted=run()
    assert.equal(accepted.status,0)
    assert.deepEqual(JSON.parse(accepted.stdout),{status:'offline-v33-staging-receipt-matches-not-authorized',checks:[]})
    const marker='NEVER_ECHO_UPLOADED_RECEIPT'
    await writeFile(receiptFile,JSON.stringify({...attestation,migrations:{...attestation.migrations,[stagingV33MigrationNames[0]]:marker}}))
    const denied=run()
    assert.equal(denied.status,2)
    assert.deepEqual(JSON.parse(denied.stdout),{status:'blocked',checks:['migration-source-checksum-mismatch']})
    assert.ok(!(denied.stdout+denied.stderr).includes(marker))
  } finally { await rm(dir,{recursive:true,force:true}) }
})

test('the observation capture opt-in is not authorized by the promotion receipt',()=>{
  const cfg=config()
  cfg.env.ENABLE_POSTGRES_STAGING_GIS_OBSERVATIONS={type:'text',value:'true'}
  assert.ok(verify(cfg,receipt()).checks.includes('gis-observation-capture-must-remain-disabled'))
})

test('the campaign entry binding opt-in is not authorized by the promotion receipt',()=>{
  const cfg=config()
  cfg.env.ENABLE_POSTGRES_STAGING_CAMPAIGN_LOCATION_BINDING={type:'text',value:'true'}
  assert.ok(verify(cfg,receipt()).checks.includes('campaign-entry-catalog-binding-must-remain-disabled'))
})
