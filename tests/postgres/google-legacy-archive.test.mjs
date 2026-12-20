/* global structuredClone */
import process from 'node:process'
import console from 'node:console'
import { URL } from 'node:url'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import test from 'node:test'
import { snapshotSyntheticGoogleLegacy } from '../../database/postgres/proposals/google-legacy-archive.mjs'

const workspace='synthetic-google-first'
const otherWorkspace='synthetic-google-second'
const tables=[
  'agenda_google_sync','google_calendar_imports','google_calendar_candidates',
  'google_agenda_reviews','google_agenda_decisions','google_calendar_audit',
]
const migrationNames=[
  '0001_identity_and_access','0002_atomic_invitation_identity','0003_agenda',
  '0004_google_calendar_connection','0005_agenda_google_sync','0006_google_calendar_incremental_import',
  '0007_google_skip_local_only_updates','0008_google_agenda_reconciliation',
]

function fixture() {
  const source=new DatabaseSync(':memory:')
  source.exec('PRAGMA foreign_keys=ON')
  for(const name of migrationNames) source.exec(readFileSync(new URL(`../../database/migrations/${name}.sql`,import.meta.url),'utf8'))
  source.exec(`
    INSERT INTO workspaces VALUES ('${workspace}','Synthetic A'),('${otherWorkspace}','Synthetic B');
    INSERT INTO identities VALUES ('synthetic-a','fixture-a@example.invalid',1),('synthetic-b','fixture-b@example.invalid',1);
    INSERT INTO agenda_entries VALUES
      ('${workspace}','agenda-shared-id','synthetic-a','office','Private local synthetic details','','',1,2,'scheduled',1,1,1,'synthetic-a'),
      ('${otherWorkspace}','agenda-shared-id','synthetic-b','office','Other synthetic details','','',1,2,'scheduled',1,1,1,'synthetic-b');
    INSERT INTO google_calendar_connections(subject,workspace_id,google_subject,google_email,refresh_sealed,created_at)
      VALUES ('synthetic-a','${workspace}','provider-user-a','fixture-a@example.invalid','fixture-refresh-secret',1),
             ('synthetic-b','${otherWorkspace}','provider-user-b','fixture-b@example.invalid','fixture-refresh-b',1);
    UPDATE google_calendar_connections SET calendar_id='calendar-private-a',calendar_name='Calendar fixture name'
      WHERE subject='synthetic-a';
    UPDATE google_calendar_connections SET calendar_id='calendar-private-b',calendar_name='Calendar fixture other'
      WHERE subject='synthetic-b';
    INSERT INTO google_calendar_pull(subject,calendar_id,generation,sync_token,page_token,lease)
      SELECT subject,calendar_id,sync_generation,'fixture-cursor','fixture-page','fixture-pull-lease' FROM google_calendar_connections;
    INSERT INTO agenda_google_sync(workspace_id,agenda_id,subject,calendar_id,google_subject,generation,remote_id,request_meet,applied_version,
      meet_status,meet_url,lease,lease_expires_at,accepted_fingerprint)
      SELECT workspace_id,'agenda-shared-id',subject,calendar_id,google_subject,sync_generation,'provider-linked-id',1,1,
        'ready','https://meet.google.com/fixture-meet','fixture-link-lease',250,'fixture-fingerprint'
      FROM google_calendar_connections WHERE subject='synthetic-a';
    INSERT INTO google_calendar_candidates VALUES
      ('synthetic-a','provider-imported-id','fixture-import-etag','fixture-title-imported',300,400,1),
      ('synthetic-a','provider-candidate-a1','fixture-candidate-etag','fixture-title-pending-one',500,600,1),
      ('synthetic-a','provider-candidate-a2','fixture-candidate-etag','fixture-title-pending-two',500,600,1),
      ('synthetic-b','provider-candidate-b1','fixture-candidate-etag','other fixture content',800,900,1);
    INSERT INTO google_calendar_imports(workspace_id,google_subject,calendar_id,event_id,agenda_id,imported_by,imported_at,source_etag)
      VALUES ('${workspace}','provider-user-a','calendar-private-a','provider-imported-id','agenda-imported','synthetic-a',2,'fixture-import-etag');
    INSERT INTO google_agenda_reviews VALUES
      ('synthetic-a','${workspace}','agenda-shared-id','fixture-revision-a',1,'update','fixture-title-review',10,20,'fixture-fingerprint'),
      ('synthetic-b','${otherWorkspace}','agenda-shared-id','fixture-revision-b',1,'update','other fixture review',11,22,'fixture-fingerprint');
    INSERT INTO google_agenda_decisions VALUES ('${workspace}','agenda-shared-id','fixture-prior-revision','synthetic-a',1,'local',10);
  `)
  return source
}

test('archives local provenance from six real legacy relations without provider or execution state',()=>{
  const source=fixture()
  try {
    source.exec('PRAGMA query_only=ON')
    const output=snapshotSyntheticGoogleLegacy(source,workspace)
    assert.equal(output.mode,'archive-only')
    assert.deepEqual(Object.keys(output.records),tables)
    assert.deepEqual(Object.values(output.counts),[1,1,2,1,1,2])
    assert.deepEqual(output.records.agenda_google_sync,[{
      agenda_id:'agenda-shared-id',subject:'synthetic-a',request_meet:1,applied_version:1,meet_status:'ready',review_hold:0,
    }])
    assert.deepEqual(output.records.google_calendar_imports,[{agenda_id:'agenda-imported',imported_by:'synthetic-a',imported_at:2}])
    assert.deepEqual(output.records.google_calendar_candidates,Array.from({length:2},()=>({subject:'synthetic-a',starts_at:500,ends_at:600})))
    assert.deepEqual(output.records.google_agenda_reviews,[{agenda_id:'agenda-shared-id',subject:'synthetic-a',change:'update',starts_at:10,ends_at:20}])
    assert.deepEqual(output.records.google_agenda_decisions,[{agenda_id:'agenda-shared-id',actor_subject:'synthetic-a',local_version:1,choice:'local',decided_at:10}])
    assert.deepEqual(output.records.google_calendar_audit.map(event=>event.action),['connected','calendar_selected'])
    const receipt=JSON.stringify(output)
    assert.doesNotMatch(receipt,/provider-|fixture-refresh|fixture-(cursor|page|.*lease|.*etag|fingerprint|.*revision|title|meet)|calendar-private|example\.invalid|synthetic-b/)
    assert.deepEqual(JSON.parse(receipt),output)
    assert.deepEqual(snapshotSyntheticGoogleLegacy(source,workspace),output)
    assert.equal(source.prepare('SELECT count(*) AS n FROM agenda_entries').get().n,3)
    assert.deepEqual(source.prepare('PRAGMA foreign_key_check').all(),[])
  } finally { source.close() }
})

test('rejects wrong scope without mutating the source and never queries a nonsynthetic workspace',()=>{
  const source=fixture()
  try {
    assert.throws(()=>snapshotSyntheticGoogleLegacy(source,'ordinary-prod'),/reserved synthetic/)
    assert.throws(()=>snapshotSyntheticGoogleLegacy(source,'synthetic-google-unknown'),/Unknown fixture/)
    source.exec(`UPDATE google_agenda_reviews SET workspace_id='${otherWorkspace}' WHERE subject='synthetic-a';`)
    source.exec('PRAGMA query_only=ON')
    assert.throws(()=>snapshotSyntheticGoogleLegacy(source,workspace),/workspace and source grant disagree/)
    assert.throws(()=>snapshotSyntheticGoogleLegacy(source,otherWorkspace),/workspace and source grant disagree/)
    assert.equal(source.prepare('SELECT count(*) AS n FROM google_agenda_reviews').get().n,2)
  } finally { source.close() }
})

// Additional operator dry-run assertions against the actual application DDL.
test('dry-run reconciles a private decision/audit ledger; never applies queued or provider state', async()=>{
  const { PGlite }=await import('@electric-sql/pglite')
  const { reconcileSyntheticGoogleArchive }=await import('../../database/postgres/proposals/google-legacy-reconciliation.mjs')
  const source=fixture()
  const target=new PGlite()
  try {
    source.exec(`
      INSERT INTO google_agenda_decisions VALUES
        ('${workspace}','agenda-shared-id','fixture-tied-revision','synthetic-a',1,'local',10),
        ('${workspace}','agenda-shared-id','fixture-later-revision','synthetic-a',1,'local',15);
    `)
    source.exec('PRAGMA query_only=ON')
    const archive=snapshotSyntheticGoogleLegacy(source,workspace)
    const names=['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda','0006_google_oauth',
      '0007_agenda_google_outbox','0008_google_reconciliation']
    for(const name of names) await target.exec(readFileSync(new URL(`../../database/postgres/${name}.sql`,import.meta.url),'utf8'))
    await target.exec(`
      INSERT INTO ayn_office.workspaces VALUES ('${workspace}','Synthetic A'),('${otherWorkspace}','Synthetic B');
      INSERT INTO ayn_office.identities VALUES ('synthetic-a','fixture-a@example.invalid',1),('synthetic-b','fixture-b@example.invalid',1);
      INSERT INTO ayn_office.agenda_entries(workspace_id,id,owner_subject,visibility,title,location,notes,
        starts_at,ends_at,status,version,created_at,updated_at,updated_by)
      VALUES ('${workspace}','agenda-shared-id','synthetic-a','office','Local agenda A','','',1,2,'scheduled',1,1,1,'synthetic-a'),
        ('${workspace}','agenda-imported','synthetic-a','office','Locally retained imported agenda','','',300,400,'scheduled',1,2,2,'synthetic-a'),
        ('${otherWorkspace}','agenda-imported','synthetic-b','office','Different workspace agenda','','',3,4,'scheduled',1,1,1,'synthetic-b');
    `)
    const run=payload=>target.transaction(async tx=>{
      await tx.exec('SET TRANSACTION READ ONLY')
      return reconcileSyntheticGoogleArchive(payload,tx)
    })
    const receipt=await run(archive)
    assert.deepEqual(receipt.counts,{
      source:archive.counts,businessEvidence:5,inertAssociations:2,discardedPending:3,runtimeRowsToWrite:0,
    })
    assert.deepEqual(receipt.ledgers.decisions.buckets.map(({second,order,records})=>[second,order,records.length]),
      [[10,'ambiguous',2],[15,'single',1]])
    assert.deepEqual(receipt.ledgers.audit.records.map(({action})=>action),['connected','calendar_selected'])
    assert.deepEqual(receipt.inertAssociations.importLineage,archive.records.google_calendar_imports)
    assert.deepEqual(receipt.discardedPending,{candidates:2,reviews:1})

    const invalid=structuredClone(archive)
    invalid.records.google_calendar_imports[0].event_id='provider-private'
    await assert.rejects(run(invalid),/Non-allowlisted/)
    const missing=structuredClone(archive)
    missing.records.google_calendar_imports[0].imported_by='synthetic-absent-actor'
    await assert.rejects(run(missing),/Unmapped local/)
    const impossible=structuredClone(archive)
    impossible.records.google_agenda_decisions[0].choice='google'
    await assert.rejects(run(impossible),/omits a historical decision/)
    await target.exec(`DELETE FROM ayn_office.agenda_audit WHERE workspace_id='${workspace}' AND agenda_id='agenda-imported';
      DELETE FROM ayn_office.agenda_entries WHERE workspace_id='${workspace}' AND id='agenda-imported';`)
    await assert.rejects(run(archive),/Unmapped workspace-scoped/)
    for(const name of [...tables,'google_calendar_connections','google_calendar_pull','google_oauth_states']) {
      assert.equal((await target.query(`SELECT count(*)::int AS n FROM ayn_office.${name}`)).rows[0].n,0)
    }
    assert.equal(source.prepare('SELECT count(*) AS n FROM google_agenda_decisions').get().n,3)
    if(process.env.AYN_SYNTH_HISTORY_PROOF==='1')console.log('AYN_HISTORY_RECEIPT '+JSON.stringify({kind:'redacted-google-archive',tables:Object.keys(archive.counts),runtimeRowsToWrite:receipt.counts.runtimeRowsToWrite}))
  } finally {
    source.close()
    await target.close()
  }
})
