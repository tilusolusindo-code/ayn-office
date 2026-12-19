import assert from 'node:assert/strict'
import { test } from 'node:test'
import { digestCutoverManifest, inspectHistoryCutoverEvidence } from '../../database/postgres/history-cutover-preflight.mjs'

const names=["workspaces", "identities", "mandates", "invitations", "sessions", "access_events", "access_divisions", "access_audit", "access_notifications", "agenda_entries", "agenda_audit", "agenda_google_sync", "google_agenda_decisions", "google_agenda_reviews", "google_calendar_audit", "google_calendar_candidates", "google_calendar_connections", "google_calendar_imports", "google_calendar_pull", "google_oauth_states", "team_tasks", "team_task_attachments", "team_task_attachment_audit", "team_task_audit", "team_task_checklist", "team_checklist_audit", "team_task_comments", "team_task_comment_audit", "team_task_comment_notifications", "team_task_notifications", "team_task_transfers", "approval_audit", "approval_notifications", "approval_requests", "pora_division_audit", "pora_event_access_closures", "pora_event_audit", "pora_event_report_audit", "pora_event_reports", "pora_events", "pora_program_audit", "pora_programs", "pora_report_exports", "pora_report_finance_snapshots", "finance_budget_audit", "finance_budget_exports", "finance_budget_lines", "finance_entries", "finance_entry_audit", "finance_export_audit", "finance_proof_reads", "finance_proofs", "archive_attachment_reads", "archive_attachments", "secretariat_document_exports", "secretariat_document_versions", "secretariat_letter_audit", "secretariat_letters", "cms_draft_revisions", "cms_snapshot_exports", "commerce_demo_gifts", "commerce_demo_orders", "push_browser_subscriptions", "push_demo_deliveries", "push_demo_devices", "push_demo_preferences", "demo_operator_audit", "demo_seed_registry"]
const onlySource=new Set(['demo_operator_audit','demo_seed_registry'])
const google=['agenda_google_sync','google_agenda_decisions','google_agenda_reviews',
  'google_calendar_audit','google_calendar_candidates','google_calendar_imports']
const restart=['sessions','google_calendar_connections','google_oauth_states','google_calendar_pull',
  'push_browser_subscriptions','push_demo_deliveries','push_demo_devices','push_demo_preferences']
const sha=c=>c.repeat(64)
const fixture=()=>{
  const scope={digest:sha('1'),approvalDigest:sha('2'),watermark:sha('3'),manifestDigest:sha('4'),dispositionDigest:sha('5'),
    freezeAt:'2026-01-01T00:01:00.000Z'}
  const bundle=(tables,environment,receipt,captureAt)=>({
    scopeDigest:scope.digest,watermark:scope.watermark,captureAt,environmentDigest:sha(environment),operationReceiptDigest:sha(receipt),
    tables:Object.fromEntries(tables.map(name=>[name,{rows:1,digest:sha('b')}])),archives:{},
    attachments:Object.fromEntries(['archive','finance','team'].map(kind=>[kind,{objects:1,bytes:50,digest:sha('a')}])),
  })
  const source=bundle(names,'6','7','2026-01-01T00:02:00.000Z')
  const restored=bundle(names,'8','9','2026-01-01T00:03:00.000Z')
  const shadow=bundle(names.filter(name=>!onlySource.has(name)),'a','b','2026-01-01T00:04:00.000Z')
  for (const name of [...restart,...google]) shadow.tables[name]={rows:0,digest:sha('c')}
  for (const name of google) shadow.archives[name]={...source.tables[name]}
  const plan={baselineReleaseDigest:sha('c'),rollbackReviewDigest:sha('d'),forwardRecoveryReviewDigest:sha('e'),
    exclusiveWriter:true,beforeWrites:'restore-routing-to-old-writer',afterWrites:'stop-write-and-reconcile-before-routing'}
  scope.manifestDigest=digestCutoverManifest(source)
  return {version:1,scope,source,restored,shadow,plan}
}
const inspect=e=>inspectHistoryCutoverEvidence(e)
test('aligned evidence does not authorize production',()=>{
  const result=inspect(fixture())
  assert.deepEqual(result,{status:'evidence-aligned-not-authorized',
    tables:{source:68,shadow:66,boundedOperational:4,archiveOnlyGoogle:6},blockers:[]})
})
test('mismatched watermark, reused environment and before-freeze snapshot block',()=>{
  const e=fixture()
  e.restored.watermark=sha('f')
  e.restored.environmentDigest=e.source.environmentDigest
  e.source.captureAt='2026-01-01T00:00:00.000Z'
  const {status,blockers}=inspect(e)
  assert.equal(status,'blocked')
  assert.ok(blockers.some(({code})=>code==='source-scope-or-watermark-mismatch'))
  assert.ok(blockers.some(({code})=>code==='restore-or-shadow-not-independent'))
  assert.ok(blockers.some(({code})=>code==='capture-before-write-freeze'))
})
test('bounded replay, archive and restored attachment digest must independently match',()=>{
  const e=fixture()
  e.shadow.tables.team_checklist_audit.digest=sha('a')
  e.shadow.tables.google_calendar_audit.rows=1
  e.shadow.archives.google_calendar_audit.digest=sha('c')
  e.restored.attachments.archive.digest=sha('f')
  const {status,blockers}=inspect(e)
  assert.equal(status,'blocked')
  assert.ok(blockers.some(b=>b.code==='bounded-replay-parity-failed'&&b.table==='team_checklist_audit'))
  assert.ok(blockers.some(b=>b.code==='google-live-history-replayed'&&b.table==='google_calendar_audit'))
  assert.ok(blockers.some(b=>b.code==='google-archive-parity-failed'&&b.table==='google_calendar_audit'))
  assert.ok(blockers.some(b=>b.code==='restored-attachment-parity-failed'))
})
test('failed historic restore and reversing a new writer are not treated as rollback success',()=>{
  const e=fixture()
  e.restored.tables.secretariat_letters.rows=0
  e.plan.afterWrites='restore-routing-to-old-writer'
  const {status,blockers}=inspect(e)
  assert.equal(status,'blocked')
  assert.ok(blockers.some(b=>b.code==='restored-table-parity-failed'&&b.table==='secretariat_letters'))
  assert.ok(blockers.some(b=>b.code==='unsafe-or-unreviewed-write-direction'))
})
test('unknown table, absent tables or invalid evidence are blocked without echoing inputs',()=>{
  const e=fixture()
  delete e.source.tables.identities
  assert.deepEqual(inspect(e).blockers.map(b=>b.code),['source-manifest-digest-mismatch','unreviewed-table-inventory'])
  e.secret='unknown-must-not-appear'
  const output=JSON.stringify(inspect(e))
  assert.match(output,/invalid-evidence-envelope/)
  assert.doesNotMatch(output,/unknown-must-not-appear/)
})
