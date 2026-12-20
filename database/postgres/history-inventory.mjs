import assert from 'node:assert/strict'

const tokenize = (words) => words.trim().split(/\s+/)
const scope = Object.freeze({
  iam: tokenize('workspaces identities mandates invitations sessions access_events access_divisions access_audit access_notifications'),
  agenda: tokenize('agenda_entries agenda_audit'),
  google: tokenize('agenda_google_sync google_agenda_decisions google_agenda_reviews google_calendar_audit google_calendar_candidates google_calendar_connections google_calendar_imports google_calendar_pull google_oauth_states'),
  team: tokenize('team_tasks team_task_attachments team_task_attachment_audit team_task_audit team_task_checklist team_checklist_audit team_task_comments team_task_comment_audit team_task_comment_notifications team_task_notifications team_task_transfers'),
  approval: tokenize('approval_audit approval_notifications approval_requests'),
  pora: tokenize('pora_division_audit pora_event_access_closures pora_event_audit pora_event_report_audit pora_event_reports pora_events pora_program_audit pora_programs pora_report_exports pora_report_finance_snapshots'),
  finance: tokenize('finance_budget_audit finance_budget_exports finance_budget_lines finance_entries finance_entry_audit finance_export_audit finance_proof_reads finance_proofs'),
  secretariat: tokenize('archive_attachment_reads archive_attachments secretariat_document_exports secretariat_document_versions secretariat_letter_audit secretariat_letters'),
  cms: tokenize('cms_draft_revisions cms_snapshot_exports'),
  commerce: tokenize('commerce_demo_gifts commerce_demo_orders'),
  push: tokenize('push_browser_subscriptions push_demo_deliveries push_demo_devices push_demo_preferences'),
  simulator: tokenize('demo_operator_audit demo_seed_registry'),
})
const reviewed = Object.fromEntries(Object.entries(scope).flatMap(([domain,names])=>names.map(name=>[name,domain])))
const sourceOnly = new Set(scope.simulator)
export const legacyHistoryLayout='legacy-d1-postgres-v1'
export const nativeHistoryLayout='postgres-v33-0038-0044'
export const nativeSupersessionHistoryLayout='postgres-v33-0038-0045'
export const nativeGisObservationHistoryLayout='postgres-v33-0038-0046'
export const nativeEntryBindingHistoryLayout='postgres-v33-0038-0047'
// These are new PostgreSQL runtime history, never present in a D1 snapshot.
// An independently used PostgreSQL target must be backed up/reconciled separately;
// its native rows cannot be excluded by relabeling or deleted to pass this gate.
export const nativeHistoryTables=Object.freeze(tokenize(`campaign_registers campaign_register_plans campaign_register_audit
  finance_annual_cash_classifications annual_agenda_drafts annual_agenda_review_requests annual_agenda_reviews annual_agenda_finals
  campaign_register_source_links annual_agenda_download_audit`))
export const nativeSupersessionHistoryTables=Object.freeze([...nativeHistoryTables,'campaign_register_supersessions'])
export const nativeGisObservationHistoryTables=Object.freeze([...nativeSupersessionHistoryTables,'gis_catalog_observations'])
export const nativeEntryBindingHistoryTables=Object.freeze([...nativeGisObservationHistoryTables,'campaign_entry_catalog_bindings'])
export function nativeHistoryTablesFor(targetLayout) {
  if (targetLayout===nativeEntryBindingHistoryLayout) return nativeEntryBindingHistoryTables
  if (targetLayout===nativeGisObservationHistoryLayout) return nativeGisObservationHistoryTables
  if (targetLayout===nativeHistoryLayout) return nativeHistoryTables
  if (targetLayout===nativeSupersessionHistoryLayout) return nativeSupersessionHistoryTables
  return []
}
const restartOnly = new Set(tokenize('sessions google_calendar_connections google_oauth_states google_calendar_pull push_browser_subscriptions push_demo_deliveries push_demo_devices push_demo_preferences'))

export function auditHistoryInventory(sourceTables,targetTables,coverage,{targetLayout=legacyHistoryLayout}={}) {
  assert.ok([legacyHistoryLayout,nativeHistoryLayout,nativeSupersessionHistoryLayout,nativeGisObservationHistoryLayout,nativeEntryBindingHistoryLayout].includes(targetLayout),'Unknown target history layout')
  const expectedNative=nativeHistoryTablesFor(targetLayout)
  const from=new Set(sourceTables)
  const to=new Set(targetTables)
  const exercised=Object.keys(coverage)
  const actual=new Set([...from,...to])
  const expected=Object.keys(reviewed)
  assert.deepEqual([...actual].sort(),[...expected,...expectedNative].sort(),'Schema table inventory changed: review and classify before reporting readiness')
  for (const name of expectedNative) {
    assert.ok(!from.has(name)&&to.has(name),'Native PostgreSQL table must be target-only: '+name)
  }
  for (const name of expected) {
    assert.ok(from.has(name),'Unexpected target-only table: '+name)
    assert.equal(to.has(name),!sourceOnly.has(name),'Table parity classification changed: '+name)
  }
  for (const name of exercised) {
    assert.ok(from.has(name)&&to.has(name)&&!restartOnly.has(name),'Invalid rehearsal coverage: '+name)
    assert.ok(Number.isSafeInteger(coverage[name])&&coverage[name]>0,'No fixture verified: '+name)
  }
  const domains=Object.fromEntries(Object.entries(scope).map(([domain,names])=>[domain,{
    verified:names.filter(name=>Object.hasOwn(coverage,name)),
    pending:names.filter(name=>!Object.hasOwn(coverage,name)&&!sourceOnly.has(name)&&!restartOnly.has(name)),
    rebuildWithoutImport:names.filter(name=>restartOnly.has(name)),
    simulatorOnly:names.filter(name=>sourceOnly.has(name)),
  }]))
  return { sourceTableCount:from.size,targetTableCount:to.size,verified:exercised.length,
    pending:Object.values(domains).reduce((sum,domain)=>sum+domain.pending.length,0),domains,
    ...(expectedNative.length?{targetOnlyNative:[...expectedNative]}:{}) }
}

export async function inspectSyntheticInventory(source,target,coverage) {
  const sqlite=source.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*'").all()
  const pg=(await target.query("SELECT table_name AS name FROM information_schema.tables WHERE table_schema='ayn_office' AND table_type='BASE TABLE'")).rows
  const targetTables=pg.map(x=>x.name)
  const targetLayout=targetTables.includes('campaign_entry_catalog_bindings')?nativeEntryBindingHistoryLayout
    :targetTables.includes('gis_catalog_observations')?nativeGisObservationHistoryLayout
    :targetTables.includes('campaign_register_supersessions')?nativeSupersessionHistoryLayout
    :nativeHistoryTables.some(name=>targetTables.includes(name))?nativeHistoryLayout:legacyHistoryLayout
  const result=auditHistoryInventory(sqlite.map(x=>x.name),targetTables,coverage,{targetLayout})
  // These tables may contain reusable credentials, sessions or consent state. Check emptiness only.
  for(const name of restartOnly) {
    const row=(await target.query('SELECT COUNT(*)::int AS count FROM ayn_office.'+name)).rows[0]
    assert.equal(row.count,0,'Restart-only rows must not be imported: '+name)
  }
  for(const name of result.targetOnlyNative??[]) {
    const row=(await target.query('SELECT COUNT(*)::int AS count FROM ayn_office.'+name)).rows[0]
    assert.equal(row.count,0,'History rehearsal requires empty native tables; preserve separately: '+name)
  }
  return result
}
