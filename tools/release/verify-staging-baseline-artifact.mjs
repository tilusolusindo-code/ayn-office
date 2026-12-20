import console from 'node:console'
import { readFile, stat } from 'node:fs/promises'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

const expectedBindings = ['ACCESS_AUDIENCE','ACCESS_TEAM_DOMAIN','APP_MODE','ASSETS','ATTACHMENT_PROVIDER',
  'AYN_HYPERDRIVE','SUPABASE_PROJECT_REF','SUPABASE_STORAGE_SECRET_KEY']
const configFields = ['assets','compatibilityDate','compatibilityFlags','env','manifest','name','previewUrls','workersDev']
const exact = (value, allowed) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === allowed.length && allowed.every(key => Object.hasOwn(value, key))
const typed = (env,key,type,fields) => exact(env?.[key],fields) && env[key].type === type

// Matches the reviewed PostgreSQL staging location only. Do not probe targets or deploy.
const staging = Object.freeze({
  worker:'ayn-office-postgres-staging',
  hyperdriveId:'150d76123c9341019f239602b89a05c0',
  supabaseProject:'nscbitmsewmixfcojaka',
})
const productionAudience='7e89f4eaf4f1d5a7d720cc73761212b98c362bc7ff3c53b8038948927cdea40a'
const validTeam = team => typeof team === 'string' && team.length <= 84
  && /^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) && team.trim() === team
const validAudience = audience => typeof audience === 'string' && audience.length === 64
  && /^[a-f0-9]{64}$/.test(audience) && audience !== productionAudience

/**
 * Intentionally rejects every optional provider, fixture, scanner and schedule binding.
 * The operator takes expectedAccess from a separately verified staging Access policy,
 * not by copying values out of the artifact. Passing is not live authentication evidence,
 * deployment authorization, migration approval, or a production readiness verdict.
 */
export function verifyStagingBaselineArtifact(config, expectedAccess) {
  const problems = []
  const runtime = config?.env
  if (!exact(config,configFields)) problems.push('unexpected-config-fields')
  if (config?.name !== staging.worker || config?.workersDev !== false || config?.previewUrls !== false) {
    problems.push('unexpected-worker-or-preview-policy')
  }
  if (!exact(config?.assets,['notFoundHandling','runWorkerFirst'])
    || config.assets.notFoundHandling !== 'single-page-application' || config.assets.runWorkerFirst !== true) {
    problems.push('assets-can-bypass-worker')
  }
  if (!exact(config?.manifest,['type','mainModule','modules']) || config.manifest.type !== 'partial'
    || config.manifest.mainModule !== 'index.js' || !exact(config.manifest.modules,[])) {
    problems.push('unexpected-module-layout')
  }
  if (typeof config?.compatibilityDate !== 'string' || config.compatibilityDate.length !== 10
    || !/^\d{4}-\d{2}-\d{2}$/.test(config.compatibilityDate)
    || !Number.isFinite(Date.parse(config.compatibilityDate))
    || new Date(config.compatibilityDate).toISOString().slice(0,10) !== config.compatibilityDate
    || !Array.isArray(config.compatibilityFlags) || config.compatibilityFlags.length !== 1
    || config.compatibilityFlags[0] !== 'nodejs_compat') problems.push('unexpected-compatibility')
  if (!exact(runtime,expectedBindings) || !typed(runtime,'ASSETS','assets',['type'])
    || !typed(runtime,'AYN_HYPERDRIVE','hyperdrive',['type','id'])
    || !typed(runtime,'SUPABASE_STORAGE_SECRET_KEY','secret',['type'])
    || ['ACCESS_AUDIENCE','ACCESS_TEAM_DOMAIN','APP_MODE','ATTACHMENT_PROVIDER','SUPABASE_PROJECT_REF']
      .some(name => !typed(runtime,name,'text',['type','value']))) {
    problems.push('unexpected-or-unsafe-bindings')
  }
  if (runtime?.APP_MODE?.value !== 'development' || runtime?.ATTACHMENT_PROVIDER?.value !== 'supabase'
    || runtime?.AYN_HYPERDRIVE?.id !== staging.hyperdriveId
    || runtime?.SUPABASE_PROJECT_REF?.value !== staging.supabaseProject) problems.push('unexpected-data-target')
  if (!exact(expectedAccess,['teamDomain','audience']) || !validTeam(expectedAccess.teamDomain) || !validAudience(expectedAccess.audience)
    || runtime?.ACCESS_TEAM_DOMAIN?.value !== expectedAccess.teamDomain || runtime?.ACCESS_AUDIENCE?.value !== expectedAccess.audience) {
    problems.push('staging-access-evidence-mismatch')
  }
  return { status: problems.length ? 'blocked' : 'offline-staging-baseline-verified-not-authorized', checks: problems }
}

async function cli() {
  try {
    if (process.argv.length !== 3) throw new Error()
    const path = process.argv[2]
    const file = await stat(path)
    if (!file.isFile() || file.size > 65_536) throw new Error()
    const config = JSON.parse(await readFile(path,'utf8'))
    const result = verifyStagingBaselineArtifact(config, {
      teamDomain:process.env.AYN_VERIFIED_STAGING_ACCESS_TEAM_DOMAIN,
      audience:process.env.AYN_VERIFIED_STAGING_ACCESS_AUDIENCE,
    })
    console.log(JSON.stringify(result))
    return result.checks.length ? 2 : 0
  } catch {
    console.log(JSON.stringify({status:'blocked',checks:['missing-or-invalid-artifact']}))
    return 2
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) process.exitCode = await cli()
