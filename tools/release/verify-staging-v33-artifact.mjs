import console from 'node:console'
import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { verifyStagingBaselineArtifact } from './verify-staging-baseline-artifact.mjs'

const flag='ENABLE_POSTGRES_STAGING_V33'
const captureFlag='ENABLE_POSTGRES_STAGING_GIS_OBSERVATIONS'
const bindingFlag='ENABLE_POSTGRES_STAGING_CAMPAIGN_LOCATION_BINDING'
export const stagingV33MigrationNames=Object.freeze([
  '0038_campaign_register_runtime.sql',
  '0039_annual_cash_classification.sql',
  '0040_gis_catalog_activity_counts.sql',
  '0041_annual_agenda_runtime.sql',
  '0042_campaign_source_links.sql',
  '0043_annual_agenda_download_audit.sql',
  '0044_annual_cash_classification_preview.sql',
  '0045_campaign_plan_supersession.sql',
  '0046_gis_catalog_observations.sql',
  '0047_campaign_entry_catalog_bindings.sql',
  '0048_pora_report_finalized_at_ms.sql',
])
const stage=Object.freeze({
  environment:'private-staging',
  worker:'ayn-office-postgres-staging',
  hyperdriveId:'150d76123c9341019f239602b89a05c0',
  supabaseProject:'nscbitmsewmixfcojaka',
  grantRole:'ayn_staging_iam_agenda',
  runtimeSessionUser:'ayn_app_staging',
  runtimeEffectiveUser:'ayn_app_staging',
})
const capabilities=Object.freeze(['campaignRegister','annualCashClassification','gisCatalogActivityCounts','annualAgendaLifecycle',
  'campaignSourceLinks','annualAgendaDownloadAudit','annualCashClassificationPreview','campaignPlanSupersession','gisCatalogObservationSchemaAndGrants','campaignEntryCatalogBindingSchemaAndGrants','poraReportFinalizationSeal'])
const controls=Object.freeze(['catalogProbeReadOnly','noProductionChanges','noHistoricalOrRealDataImport','noRoleEscalation',
  'cashClassificationPublishDisabled','gisCatalogObservationCaptureDisabled','campaignEntryCatalogBindingDisabled'])
const expectedReceiptFields=['version','sourceCommit','observedAt','target','migrationOrder','migrations','capabilities','controls']
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)
const exact=(value,names)=>record(value)&&Object.keys(value).length===names.length&&names.every(name=>Object.hasOwn(value,name))
const code=(value,length)=>typeof value==='string'&&value.length===length&&!/[^a-f0-9]/.test(value)
const trueOnly=(value,names)=>exact(value,names)&&names.every(name=>value[name]===true)
const maxAgeMs=24*60*60*1000

/**
 * Offline check for an optional V3.3 candidate. Input must be obtained from a
 * separately verified direct staging login/read-only catalog probe and reviewed source.
 * A structurally matching receipt is not proof that migrations ran in Cloudflare
 * or PostgreSQL, that a receipt is authentic, or that deployment is authorized.
 * Cash classification preview is read-only; this receipt cannot verify a bank
 * source or grant publication permissions.
 */
export function verifyStagingV33Artifact(config,expectedAccess,expectedSource,receipt,now=Date.now()) {
  const checks=[]
  const switchBinding=config?.env?.[flag]
  if (!exact(switchBinding,['type','value'])||switchBinding.type!=='text'||switchBinding.value!=='true') {
    checks.push('v33-explicit-staging-flag-required')
  }
  // This candidate receipt never authorizes enabling the separate capture opt-in.
  if (Object.hasOwn(config?.env??{},captureFlag)) checks.push('gis-observation-capture-must-remain-disabled')
  if (Object.hasOwn(config?.env??{},bindingFlag)) checks.push('campaign-entry-catalog-binding-must-remain-disabled')
  const baseline=record(config?.env)?{
    ...config,
    env:Object.fromEntries(Object.entries(config.env).filter(([key])=>key!==flag)),
  }:config
  checks.push(...verifyStagingBaselineArtifact(baseline,expectedAccess).checks)

  if (!exact(receipt,expectedReceiptFields)||receipt.version!==7) {
    return {status:'blocked',checks:[...checks,'invalid-migration-receipt']}
  }
  if (!exact(expectedSource,['sourceCommit','migrations'])||!code(expectedSource.sourceCommit,40)
    || !code(receipt.sourceCommit,40)||receipt.sourceCommit!==expectedSource.sourceCommit) {
    checks.push('migration-source-commit-mismatch')
  }
  if (!Array.isArray(receipt.migrationOrder)||receipt.migrationOrder.length!==stagingV33MigrationNames.length
    || stagingV33MigrationNames.some((name,index)=>receipt.migrationOrder[index]!==name)) {
    checks.push('migration-order-mismatch')
  }
  const sourceHashes=expectedSource?.migrations
  const observedHashes=receipt.migrations
  if (!exact(sourceHashes,stagingV33MigrationNames)||!exact(observedHashes,stagingV33MigrationNames)
    || stagingV33MigrationNames.some(name=>!code(sourceHashes[name],64)||observedHashes[name]!==sourceHashes[name])
    || new Set(Object.values(sourceHashes)).size!==stagingV33MigrationNames.length) {
    checks.push('migration-source-checksum-mismatch')
  }
  if (!exact(receipt.target,Object.keys(stage))||Object.keys(stage).some(key=>receipt.target[key]!==stage[key])) {
    checks.push('migration-target-or-role-mismatch')
  }
  if (!trueOnly(receipt.capabilities,capabilities)||!trueOnly(receipt.controls,controls)) {
    checks.push('capability-or-safety-evidence-incomplete')
  }
  const at=typeof receipt.observedAt==='string'?Date.parse(receipt.observedAt):NaN
  if (!Number.isFinite(now)||!Number.isFinite(at)||new Date(at).toISOString()!==receipt.observedAt
    || at>now||now-at>maxAgeMs) checks.push('migration-receipt-stale-or-invalid')

  return {status:checks.length?'blocked':'offline-v33-staging-receipt-matches-not-authorized',checks}
}

async function readBounded(file) {
  const metadata=await lstat(file)
  if (!metadata.isFile()||metadata.size>65_536||metadata.size<1) throw new Error()
  const data=await readFile(file)
  if (data.length>65_536||data.length<1) throw new Error()
  return data
}

async function cli() {
  try {
    if (process.argv.length!==5) throw new Error()
    const [configPath,migrationsDir,receiptPath]=process.argv.slice(2)
    const [configData,receiptData,migrations]=await Promise.all([
      readBounded(configPath),
      readBounded(receiptPath),
      Promise.all(stagingV33MigrationNames.map(async name=>{
        const hash=createHash('sha256').update(await readBounded(join(migrationsDir,name))).digest('hex')
        return [name,hash]
      })),
    ])
    const result=verifyStagingV33Artifact(JSON.parse(configData.toString('utf8')),{
      teamDomain:process.env.AYN_VERIFIED_STAGING_ACCESS_TEAM_DOMAIN,
      audience:process.env.AYN_VERIFIED_STAGING_ACCESS_AUDIENCE,
    },{
      sourceCommit:process.env.AYN_VERIFIED_V33_SOURCE_COMMIT,
      migrations:Object.fromEntries(migrations),
    },JSON.parse(receiptData.toString('utf8')))
    console.log(JSON.stringify(result))
    return result.checks.length?2:0
  } catch {
    console.log(JSON.stringify({status:'blocked',checks:['missing-or-invalid-v33-preflight-input']}))
    return 2
  }
}

if (process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url) process.exitCode=await cli()
