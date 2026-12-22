import assert from 'node:assert/strict'
import { test } from 'node:test'
import { auditHistoryInventory, inspectSyntheticInventory, nativeHistoryLayout, nativeHistoryTables, nativeSupersessionHistoryLayout, nativeSupersessionHistoryTables, nativeGisObservationHistoryLayout, nativeGisObservationHistoryTables, nativeEntryBindingHistoryLayout, nativeEntryBindingHistoryTables } from '../../database/postgres/history-inventory.mjs'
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
    freezeAt:'2026-01-01T00:01:00.000Z',googleProjection:'google-legacy-redacted-v1'}
  const bundle=(tables,environment,receipt,captureAt)=>({
    scopeDigest:scope.digest,watermark:scope.watermark,captureAt,environmentDigest:sha(environment),operationReceiptDigest:sha(receipt),
    tables:Object.fromEntries(tables.map(name=>[name,{rows:1,digest:sha('b')}])),archives:{},
    attachments:Object.fromEntries(['archive','finance','team'].map(kind=>[kind,{objects:1,bytes:50,digest:sha('a')}])),
  })
  const source=bundle(names,'6','7','2026-01-01T00:02:00.000Z')
  const restored=bundle(names,'8','9','2026-01-01T00:03:00.000Z')
  const shadow=bundle(names.filter(name=>!onlySource.has(name)),'a','b','2026-01-01T00:04:00.000Z')
  for (const name of [...restart,...google]) shadow.tables[name]={rows:0,digest:sha('c')}
  for (const name of google) {
    source.archives[name]={rows:source.tables[name].rows,digest:sha('d')}
    shadow.archives[name]={...source.archives[name]}
  }
  const plan={baselineReleaseDigest:sha('c'),rollbackReviewDigest:sha('d'),forwardRecoveryReviewDigest:sha('e'),
    exclusiveWriter:true,beforeWrites:'restore-routing-to-old-writer',afterWrites:'stop-write-and-reconcile-before-routing'}
  scope.manifestDigest=digestCutoverManifest(source)
  return {version:2,scope,source,restored,shadow,plan}
}
const inspect=e=>inspectHistoryCutoverEvidence(e)
test('a distinct redacted digest aligns without authorizing production',()=>{
  const e=fixture()
  assert.notEqual(e.source.tables.google_agenda_decisions.digest,e.source.archives.google_agenda_decisions.digest)
  const result=inspect(e)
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
test('a projected digest does not substitute for the full source restore receipt',()=>{
  const e=fixture()
  const name='google_agenda_reviews'
  e.restored.tables[name]={...e.source.archives[name]}
  assert.deepEqual(inspect(e).blockers,[{code:'restored-table-parity-failed',table:name}])
})
test('the frozen manifest commits the projection and rejects missing or dropped source rows',()=>{
  const e=fixture()
  const name='google_agenda_decisions'
  e.source.archives[name]={rows:0,digest:sha('e')}
  e.shadow.archives[name]={...e.source.archives[name]}
  const changed=inspect(e)
  assert.deepEqual(changed.blockers,[
    {code:'source-manifest-digest-mismatch'},
    {code:'google-source-projection-count-or-metadata-invalid',table:name},
  ])
  delete e.source.archives[name]
  e.scope.manifestDigest=digestCutoverManifest(e.source)
  assert.ok(inspect(e).blockers.some(b=>b.code==='incomplete-or-unexpected-source-archive-projection'))
})
test('old receipts and an unreviewed projection are not accepted',()=>{
  const old=fixture()
  old.version=1
  assert.deepEqual(inspect(old).blockers,[{code:'unsupported-evidence-version'}])
  const unknown=fixture()
  unknown.scope.googleProjection='unreviewed'
  assert.deepEqual(inspect(unknown).blockers,[{code:'unreviewed-google-archive-projection'}])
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

const nativeFixture=(layout=nativeHistoryLayout)=>{
  const e=fixture()
  e.version=3
  e.targetLayout=layout
  const tables=layout===nativeEntryBindingHistoryLayout?nativeEntryBindingHistoryTables
    :layout===nativeGisObservationHistoryLayout?nativeGisObservationHistoryTables
    :layout===nativeSupersessionHistoryLayout?nativeSupersessionHistoryTables:nativeHistoryTables
  for(const name of tables)e.shadow.tables[name]={rows:0,digest:digestCutoverManifest([])}
  return e
}
test('only the complete reviewed PostgreSQL-only inventory may be added to a fresh V33 shadow',()=>{
  const e=nativeFixture()
  const result=inspectHistoryCutoverEvidence(e,{requiredTargetLayout:nativeHistoryLayout})
  assert.deepEqual(result,{status:'evidence-aligned-not-authorized',
    tables:{source:68,shadow:76,boundedOperational:4,archiveOnlyGoogle:6,nativeTargetOnly:10},blockers:[]})
  assert.deepEqual(inspectHistoryCutoverEvidence(fixture(),{requiredTargetLayout:nativeHistoryLayout}).blockers,
    [{code:'unreviewed-or-unexpected-target-layout'}])
  const omitted=nativeFixture()
  delete omitted.shadow.tables.annual_agenda_download_audit
  assert.deepEqual(inspect(omitted).blockers,[{code:'unreviewed-table-inventory'}])
  const unexpected=nativeFixture()
  unexpected.shadow.tables.unreviewed_module={rows:0,digest:digestCutoverManifest([])}
  assert.deepEqual(inspect(unexpected).blockers,[{code:'unreviewed-table-inventory'}])
  const foreignSource=nativeFixture()
  foreignSource.source.tables.campaign_registers={rows:0,digest:digestCutoverManifest([])}
  foreignSource.scope.manifestDigest=digestCutoverManifest(foreignSource.source)
  assert.deepEqual(inspect(foreignSource).blockers,[{code:'unreviewed-table-inventory'}])
  const invalidRestore=nativeFixture()
  invalidRestore.restored.tables.campaign_registers={rows:0,digest:digestCutoverManifest([])}
  assert.deepEqual(inspect(invalidRestore).blockers,[{code:'restore-inventory-mismatch'}])
  const legacyWithNative=fixture()
  legacyWithNative.shadow.tables.campaign_registers={rows:0,digest:digestCutoverManifest([])}
  assert.deepEqual(inspect(legacyWithNative).blockers,[{code:'unreviewed-table-inventory'}])
})
test('nonempty native history or unsupported empty claims require separate preservation, not truncation',()=>{
  const e=nativeFixture()
  e.shadow.tables.annual_agenda_finals={rows:1,digest:sha('a')}
  e.shadow.tables.campaign_register_audit={rows:0,digest:sha('b')}
  e.shadow.tables.finance_annual_cash_classifications={rows:0,digest:'missing'}
  assert.deepEqual(inspect(e).blockers,[
    {code:'native-shadow-empty-digest-mismatch',table:'campaign_register_audit'},
    {code:'invalid-native-shadow-table-metadata',table:'finance_annual_cash_classifications'},
    {code:'native-shadow-history-not-empty-preserve-separately',table:'annual_agenda_finals'},
  ])
  assert.throws(()=>auditHistoryInventory(names,Object.keys(e.shadow.tables),{annual_agenda_finals:1},{targetLayout:nativeHistoryLayout}),
    /Invalid rehearsal coverage/)
})
test('synthetic inventory reads counts for every reviewed native table but never any data rows',async()=>{
  const e=nativeFixture(nativeSupersessionHistoryLayout)
  const source={prepare:()=>({all:()=>names.map(name=>({name}))})}
  const inspected=new Set()
  let nonempty
  const target={query:async sql=>{
    if(sql.startsWith('SELECT table_name AS name'))return {rows:Object.keys(e.shadow.tables).map(name=>({name}))}
    const match=/^SELECT COUNT\(\*\)::int AS count FROM ayn_office\.([a-z_]+)$/.exec(sql)
    assert.ok(match)
    inspected.add(match[1])
    return {rows:[{count:match[1]===nonempty?1:0}]}
  }}
  const result=await inspectSyntheticInventory(source,target,{agenda_entries:1})
  assert.deepEqual(result.targetOnlyNative,nativeSupersessionHistoryTables)
  assert.ok(nativeSupersessionHistoryTables.every(name=>inspected.has(name)))
  assert.equal(result.verified,1)
  nonempty='campaign_register_supersessions'
  await assert.rejects(()=>inspectSyntheticInventory(source,target,{agenda_entries:1}),/preserve separately: campaign_register_supersessions/)
})

test('0045 inventory explicitly adds an empty append-only supersession table and is not interchangeable with 0044',()=>{
  const e=nativeFixture(nativeSupersessionHistoryLayout)
  assert.deepEqual(inspectHistoryCutoverEvidence(e,{requiredTargetLayout:nativeSupersessionHistoryLayout}),{
    status:'evidence-aligned-not-authorized',
    tables:{source:68,shadow:77,boundedOperational:4,archiveOnlyGoogle:6,nativeTargetOnly:11},blockers:[],
  })
  assert.deepEqual(inspectHistoryCutoverEvidence(nativeFixture(),{requiredTargetLayout:nativeSupersessionHistoryLayout}).blockers,
    [{code:'unreviewed-or-unexpected-target-layout'}])
  assert.deepEqual(inspect({...e,targetLayout:nativeHistoryLayout}).blockers,[{code:'unreviewed-table-inventory'}])
  e.shadow.tables.campaign_register_supersessions={rows:1,digest:sha('d')}
  assert.deepEqual(inspect(e).blockers,[{code:'native-shadow-history-not-empty-preserve-separately',table:'campaign_register_supersessions'}])
  delete e.shadow.tables.campaign_register_supersessions
  assert.deepEqual(inspect(e).blockers,[{code:'unreviewed-table-inventory'}])
})

test('0046 never overwrites retained GIS observations during cutover',()=>{
  const e=nativeFixture(nativeGisObservationHistoryLayout)
  assert.deepEqual(inspectHistoryCutoverEvidence(e,{requiredTargetLayout:nativeGisObservationHistoryLayout}),{
    status:'evidence-aligned-not-authorized',
    tables:{source:68,shadow:78,boundedOperational:4,archiveOnlyGoogle:6,nativeTargetOnly:12},blockers:[],
  })
  assert.deepEqual(inspectHistoryCutoverEvidence(nativeFixture(nativeSupersessionHistoryLayout),
    {requiredTargetLayout:nativeGisObservationHistoryLayout}).blockers,[{code:'unreviewed-or-unexpected-target-layout'}])
  e.shadow.tables.gis_catalog_observations={rows:1,digest:sha('a')}
  assert.deepEqual(inspect(e).blockers,[{code:'native-shadow-history-not-empty-preserve-separately',table:'gis_catalog_observations'}])
})

test('0047 keeps each native entry binding out of old history import and refuses overwrite',()=>{
  const e=nativeFixture(nativeEntryBindingHistoryLayout)
  assert.deepEqual(inspectHistoryCutoverEvidence(e,{requiredTargetLayout:nativeEntryBindingHistoryLayout}),{
    status:'evidence-aligned-not-authorized',
    tables:{source:68,shadow:79,boundedOperational:4,archiveOnlyGoogle:6,nativeTargetOnly:13},blockers:[],
  })
  assert.deepEqual(inspectHistoryCutoverEvidence(nativeFixture(nativeGisObservationHistoryLayout),
    {requiredTargetLayout:nativeEntryBindingHistoryLayout}).blockers,[{code:'unreviewed-or-unexpected-target-layout'}])
  e.shadow.tables.campaign_entry_catalog_bindings={rows:1,digest:sha('a')}
  assert.deepEqual(inspect(e).blockers,[{code:'native-shadow-history-not-empty-preserve-separately',table:'campaign_entry_catalog_bindings'}])
})
