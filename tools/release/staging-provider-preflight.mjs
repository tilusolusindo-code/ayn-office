import console from 'node:console'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { Buffer } from 'node:buffer'

const staging = {
  accountId:'13e2dfb297f8a9691e35439e594d731d',
  worker:'ayn-office-postgres-staging',
  httpHyperdriveId:'150d76123c9341019f239602b89a05c0',
  runnerHyperdriveId:'74a53463107a439c9da8856c03f3ab4c',
  origin:'https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev',
}
const evidenceKeys=new Set([
  'accountId','worker','origin','mode','accessPrivacyConfirmed','totpRequired','previewUrls',
  'rollbackVersion','currentCron','flags','secretBindingNames','oauthRedirectUri','googleConsoleRedirectUri','googleCalendarPinConfirmed',
  'httpHyperdriveId','runnerHyperdriveId','knownProductionHyperdriveIds','runnerRoleMembershipConfirmed',
  'pushUatStartAt','pushUatEndAt',
])
const postgresId=/^[a-f0-9]{32}$/
const modeFlags=['ENABLE_POSTGRES_STAGING_GOOGLE','ENABLE_WEB_PUSH_TRANSPORT','ENABLE_PUSH_SIMULATION','ENABLE_DEMO']
const googleSecrets=['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GOOGLE_TOKEN_KEY']
const pushSecrets=['WEB_PUSH_VAPID_SUBJECT','WEB_PUSH_VAPID_PUBLIC_KEY','WEB_PUSH_VAPID_PRIVATE_KEY']
const allowedSecrets=new Set(['SUPABASE_STORAGE_SECRET_KEY',...googleSecrets,...pushSecrets])
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)
function utcEpoch(value) {
  if(typeof value!=='string'||value.length!==20||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value)) return NaN
  const time=Date.parse(value)
  return Number.isFinite(time)&&new Date(time).toISOString()===value.slice(0,-1)+'.000Z'?time:NaN
}
const id=value=>typeof value==='string'&&value.length===32&&postgresId.test(value)

/** Evaluate a names-only offline snapshot. Never log supplied input. */
export function stagingProviderPreflight(snapshot,now=Date.now()) {
  if (!record(snapshot)||Object.keys(snapshot).some(key=>!evidenceKeys.has(key))) return {ready:false,checks:['INVALID_EVIDENCE']}
  const errors=[]
  if (snapshot.accountId!==staging.accountId || snapshot.worker!==staging.worker ||
      snapshot.origin!==staging.origin || snapshot.mode!=='development') errors.push('NOT_EXACT_STAGING')
  if (snapshot.accessPrivacyConfirmed!==true || snapshot.totpRequired!==true ||
      snapshot.previewUrls!==false) errors.push('ACCESS_PRIVACY_NOT_CONFIRMED')
  if (typeof snapshot.rollbackVersion!=='string'||snapshot.rollbackVersion.length!==36||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(snapshot.rollbackVersion??'') ||
      !Array.isArray(snapshot.currentCron) || snapshot.currentCron.length) errors.push('NO_INACTIVE_BASELINE')
  const flags=record(snapshot.flags)?snapshot.flags:{}
  if (Object.entries(flags).some(([name,value])=>!modeFlags.includes(name)||typeof value!=='boolean')) errors.push('INVALID_FLAGS')
  const google=flags.ENABLE_POSTGRES_STAGING_GOOGLE===true
  const push=flags.ENABLE_WEB_PUSH_TRANSPORT===true
  if (!google&&!push) errors.push('NO_PROVIDER_REQUESTED')
  const names=snapshot.secretBindingNames
  if (!Array.isArray(names)||names.length!==new Set(names).size||names.some(name=>!allowedSecrets.has(name))) {
    errors.push('INVALID_SECRET_NAMES')
  }
  const has=name=>Array.isArray(names)&&names.includes(name)
  if (!has('SUPABASE_STORAGE_SECRET_KEY')) errors.push('MISSING_STORAGE_SECRET_BINDING')
  if (google&&(snapshot.oauthRedirectUri!==staging.origin+'/'||snapshot.googleConsoleRedirectUri!==staging.origin+'/')) {
    errors.push('OAUTH_CALLBACK_MISMATCH')
  }
  if (google&&snapshot.googleCalendarPinConfirmed!==true) errors.push('GOOGLE_CALENDAR_PIN_UNCONFIRMED')
  if (google&&googleSecrets.some(name=>!has(name))) errors.push('MISSING_GOOGLE_SECRET_BINDINGS')
  if (push&&pushSecrets.some(name=>!has(name))) errors.push('MISSING_PUSH_SECRET_BINDINGS')
  if (push) {
    const opens=utcEpoch(snapshot.pushUatStartAt),closes=utcEpoch(snapshot.pushUatEndAt)
    if (!(Number.isFinite(now)&&closes>opens&&closes-opens<=3_600_000&&closes>now&&opens<=now+86_400_000)) {
      errors.push('PUSH_UAT_WINDOW_INVALID')
    }
  }
  const http=snapshot.httpHyperdriveId
  const runner=snapshot.runnerHyperdriveId
  const knownProduction=snapshot.knownProductionHyperdriveIds
  if (http!==staging.httpHyperdriveId || (!push&&runner!==undefined&&runner!==staging.runnerHyperdriveId) || (knownProduction!==undefined&&(!Array.isArray(knownProduction)||knownProduction.some(item=>!id(item)))) ||
      (Array.isArray(knownProduction)&&knownProduction.some(item=>item===http||item===runner))) errors.push('HYPERDRIVE_TARGET_INVALID')
  if (push&&(runner!==staging.runnerHyperdriveId||runner===http||snapshot.runnerRoleMembershipConfirmed!==true ||
      flags.ENABLE_PUSH_SIMULATION!==true||flags.ENABLE_DEMO!==true)) errors.push('PUSH_RUNNER_NOT_ISOLATED')
  return {ready:errors.length===0,checks:errors}
}

async function cli() {
  const chunks=[]
  let size=0
  try {
    for await (const chunk of process.stdin) {
      size+=chunk.length
      if (size>16_384) throw new Error()
      chunks.push(chunk)
    }
    const result=stagingProviderPreflight(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    console.log(JSON.stringify(result))
    if (!result.ready) process.exitCode=1
  } catch {
    console.log(JSON.stringify({ready:false,checks:['INVALID_EVIDENCE']}))
    process.exitCode=1
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) await cli()
