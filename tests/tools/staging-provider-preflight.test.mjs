import process from 'node:process'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, URL } from 'node:url'
import { stagingProviderPreflight } from '../../tools/release/staging-provider-preflight.mjs'

const evidenceAt=Date.parse('2026-12-20T01:00:00Z')
const origin='https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev'
const google={ENABLE_POSTGRES_STAGING_GOOGLE:true}
const push={ENABLE_WEB_PUSH_TRANSPORT:true,ENABLE_PUSH_SIMULATION:true,ENABLE_DEMO:true}
const googleSecrets=['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GOOGLE_TOKEN_KEY']
const pushSecrets=['WEB_PUSH_VAPID_SUBJECT','WEB_PUSH_VAPID_PUBLIC_KEY','WEB_PUSH_VAPID_PRIVATE_KEY']
const create=(flags,required=[])=>({
  accountId:'13e2dfb297f8a9691e35439e594d731d',worker:'ayn-office-postgres-staging',
  origin,mode:'development',accessPrivacyConfirmed:true,totpRequired:true,previewUrls:false,
  rollbackVersion:'11111111-2222-3333-4444-555555555555',currentCron:[],
  pushUatStartAt:'2026-12-20T01:00:00Z',pushUatEndAt:'2026-12-20T01:30:00Z',
  oauthRedirectUri:origin+'/',googleConsoleRedirectUri:origin+'/',googleCalendarPinConfirmed:true,
  httpHyperdriveId:'150d76123c9341019f239602b89a05c0',runnerHyperdriveId:'74a53463107a439c9da8856c03f3ab4c',runnerRoleMembershipConfirmed:true,
  knownProductionHyperdriveIds:['c'.repeat(32)], flags,
  secretBindingNames:['SUPABASE_STORAGE_SECRET_KEY',...required],
})

test('accepts exact staged metadata with Google or Push independently opted in',()=>{
  for(const [flags,secrets] of [[google,googleSecrets],[push,pushSecrets],[{...google,...push},[...googleSecrets,...pushSecrets]]]) {
    assert.deepEqual(stagingProviderPreflight(create(flags,secrets),evidenceAt),{ready:true,checks:[]})
  }
})

test('fails closed for mixed runtime, wrong callback, absent names or shared runner',()=>{
  const good=create({...google,...push},[...googleSecrets,...pushSecrets])
  for(const [change,code] of [
    [{mode:'production'},'NOT_EXACT_STAGING'],
    [{totpRequired:false},'ACCESS_PRIVACY_NOT_CONFIRMED'],
    [{currentCron:['*/10 * * * *']},'NO_INACTIVE_BASELINE'],
    [{googleConsoleRedirectUri:origin+'/?x=1'},'OAUTH_CALLBACK_MISMATCH'],
    [{googleCalendarPinConfirmed:false},'GOOGLE_CALENDAR_PIN_UNCONFIRMED'],
    [{oauthRedirectUri:origin},'OAUTH_CALLBACK_MISMATCH'],
    [{secretBindingNames:['SUPABASE_STORAGE_SECRET_KEY',...googleSecrets]},'MISSING_PUSH_SECRET_BINDINGS'],
    [{secretBindingNames:['SUPABASE_STORAGE_SECRET_KEY',...pushSecrets]},'MISSING_GOOGLE_SECRET_BINDINGS'],
    [{httpHyperdriveId:'a'.repeat(32)},'HYPERDRIVE_TARGET_INVALID'],
    [{runnerHyperdriveId:'b'.repeat(32)},'PUSH_RUNNER_NOT_ISOLATED'],
    [{runnerHyperdriveId:good.httpHyperdriveId},'PUSH_RUNNER_NOT_ISOLATED'],
    [{runnerRoleMembershipConfirmed:false},'PUSH_RUNNER_NOT_ISOLATED'],
    [{flags:{...push,ENABLE_PUSH_SIMULATION:false}},'PUSH_RUNNER_NOT_ISOLATED'],
    [{knownProductionHyperdriveIds:[good.runnerHyperdriveId]},'HYPERDRIVE_TARGET_INVALID'],
    [{flags:{}},'NO_PROVIDER_REQUESTED'],
    [{pushUatEndAt:undefined},'PUSH_UAT_WINDOW_INVALID'],
    [{pushUatEndAt:'2026-12-20T02:01:00Z'},'PUSH_UAT_WINDOW_INVALID'],
    [{pushUatStartAt:'2026-12-19T23:00:00Z',pushUatEndAt:'2026-12-20T00:00:00Z'},'PUSH_UAT_WINDOW_INVALID'],
  ]) {
    const result=stagingProviderPreflight({...good,...change},evidenceAt)
    assert.equal(result.ready,false)
    assert.ok(result.checks.includes(code),code)
  }
})

test('CLI never echoes unapproved binding strings or malformed input',()=>{
  const path=fileURLToPath(new URL('../../tools/release/staging-provider-preflight.mjs',import.meta.url))
  const forbidden='NEVER_PRINT_THIS_SYNTHETIC_INPUT'
  const bad=create(google,[...googleSecrets,forbidden])
  for(const input of [JSON.stringify(bad),JSON.stringify({...create(google,googleSecrets),GOOGLE_CLIENT_SECRET:forbidden}),'{'+forbidden]) {
    const result=spawnSync(process.execPath,[path],{input,encoding:'utf8'})
    assert.equal(result.status,1)
    assert.equal(JSON.parse(result.stdout).ready,false)
    assert.ok(!(result.stdout+result.stderr).includes(forbidden))
  }
})


test('requires exact-calendar verification for Google only and accepts no actual calendar ID in metadata',()=>{
  const googleCandidate=create(google,googleSecrets)
  delete googleCandidate.googleCalendarPinConfirmed
  assert.deepEqual(stagingProviderPreflight(googleCandidate,evidenceAt),{ready:false,checks:['GOOGLE_CALENDAR_PIN_UNCONFIRMED']})
  const pushCandidate=create(push,pushSecrets)
  delete pushCandidate.googleCalendarPinConfirmed
  assert.deepEqual(stagingProviderPreflight(pushCandidate,evidenceAt),{ready:true,checks:[]})
  assert.equal(stagingProviderPreflight({...googleCandidate,googleAllowedCalendarId:'synthetic@group.calendar.google.com'},evidenceAt).ready,false)
})
