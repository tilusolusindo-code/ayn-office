import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'
import { URL } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

const schema = new URL('../../database/postgres/', import.meta.url)
const seed = await readFile(new URL('seed-v1-uat.sql',schema),'utf8')
const migrations = (await readdir(schema)).filter(name => /^\d{4}_.+\.sql$/.test(name) && !name.startsWith('0002_')).sort()
const ws = 'ayn-v09-uat'
const gate = "SET LOCAL ayn.uat_seed = 'ayn-v09-uat:synthetic';"

async function fixture(t) {
  const db = new PGlite()
  t.after(() => db.close())
  for (const m of migrations) await db.exec(await readFile(new URL(m,schema),'utf8'))
  await db.exec(`SET search_path = ayn_office, pg_catalog;
    INSERT INTO workspaces(id,name) VALUES ('ayn-v09-uat','AYN Office UAT Synthetic'),('unrelated','Untouched');
    INSERT INTO identities(subject,email,created_at) VALUES ('owner-local','owner@example.invalid',epoch_seconds()),('other-local','other@example.invalid',epoch_seconds());
    INSERT INTO mandates(id,subject,workspace_id,role,starts_at,expires_at) VALUES
      ('owner','owner-local','ayn-v09-uat','owner',epoch_seconds()-1,epoch_seconds()+14400),
      ('other','other-local','unrelated','owner',epoch_seconds()-1,epoch_seconds()+14400);`)
  return db
}
const apply = (db, sql=gate) => db.transaction(async (tx) => { await tx.exec(sql+seed) })
const count = async (db, table) => (await db.query(`SELECT count(*)::int AS n FROM ayn_office.${table}`)).rows[0].n
const first = async (db, table, column) => (await db.query(`SELECT ${column} FROM ayn_office.${table}`)).rows[0][column]

test('denies seed by default or when exact synthetic workspace name is absent; writes nothing', async (t) => {
  const db = await fixture(t)
  await assert.rejects(apply(db,''), /not enabled/)
  await db.query("UPDATE ayn_office.workspaces SET name='Not the synthetic workspace' WHERE id=$1",[ws])
  await assert.rejects(apply(db), /Exact synthetic UAT workspace required/)
  assert.equal(await count(db,'agenda_entries'),0)
  assert.equal(await count(db,'commerce_demo_gifts'),0)
})

test('owner-only fixture is replay-safe, rollbackable, workspace-scoped, and does not fabricate cross-role data', async (t) => {
  const db = await fixture(t)
  const revert = new Error('dry run')
  await assert.rejects(db.transaction(async (tx) => {
    await tx.exec(gate+seed)
    assert.equal(await count(tx,'agenda_entries'),2)
    throw revert
  }), (error) => error===revert)
  assert.equal(await count(db,'agenda_entries'),0)
  await apply(db)
  await db.query("UPDATE ayn_office.agenda_entries SET title='Edited in UAT',version=2 WHERE workspace_id=$1 AND visibility='office'",[ws])
  await apply(db)
  const tables = {'agenda_entries':2,'agenda_audit':3,'pora_programs':1,'pora_events':2,'pora_event_audit':2,'access_divisions':1,
    'finance_entries':3,'finance_entry_audit':3,'finance_budget_lines':1,'secretariat_letters':1,'secretariat_document_versions':2,
    'commerce_demo_gifts':1,'commerce_demo_orders':1,'identities':2,'mandates':2,'sessions':0,'invitations':0,
    'team_tasks':0,'approval_requests':0,'approval_notifications':0,'cms_draft_revisions':0,'pora_event_reports':0,
    'archive_attachments':0,'finance_proofs':0,'google_calendar_connections':0,'push_browser_subscriptions':0}
  for (const [table,n] of Object.entries(tables)) assert.equal(await count(db,table),n,table)
  assert.equal(await first(db,'commerce_demo_gifts','remaining'),35)
  for (const table of ['agenda_entries','pora_programs','pora_events','finance_entries','finance_budget_lines','secretariat_letters','secretariat_document_versions','commerce_demo_gifts','commerce_demo_orders']) {
    assert.equal((await db.query(`SELECT count(*)::int n FROM ayn_office.${table} WHERE workspace_id<>$1`,[ws])).rows[0].n,0,table)
  }
  assert.equal((await db.query("SELECT title FROM ayn_office.agenda_entries WHERE workspace_id=$1 AND visibility='office'",[ws])).rows[0].title,'Edited in UAT')
})

test('only a separately seeded synthetic PA enables cross-role fixtures and normal audit/notification triggers', async (t) => {
  const db = await fixture(t)
  await db.exec(`INSERT INTO ayn_office.identities(subject,email,created_at)
    VALUES ('ayn-v1-uat-pa','synthetic-pa@example.invalid',ayn_office.epoch_seconds());
    INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
    VALUES ('pa','ayn-v1-uat-pa','ayn-v09-uat','assistant','owner',ayn_office.epoch_seconds()-1,ayn_office.epoch_seconds()+7200);`)
  await apply(db)
  await apply(db)
  for (const table of ['team_tasks','team_task_audit','team_task_notifications','approval_requests','approval_audit','approval_notifications',
    'cms_draft_revisions','pora_event_reports','pora_event_report_audit']) {
    assert.equal(await count(db,table),1,table)
  }
  assert.equal(await first(db,'team_tasks','assignee_mandate_id'),'pa')
  assert.equal(await first(db,'approval_requests','requester_mandate_id'),'pa')
  assert.equal(await first(db,'approval_requests','reviewer_mandate_id'),'owner')
  assert.equal(await first(db,'cms_draft_revisions','actor_mandate_id'),'pa')
  assert.equal(await count(db,'sessions'),0)
  assert.equal(await count(db,'invitations'),0)
})
