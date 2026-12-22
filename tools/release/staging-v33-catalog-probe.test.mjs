import assert from 'node:assert/strict'
import { readFile,readdir } from 'node:fs/promises'
import test from 'node:test'
import { URL } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

const root=new URL('../../database/postgres/',import.meta.url)
const probe=await readFile(new URL('./staging-v33-catalog-probe.sql',import.meta.url),'utf8')
test('metadata probe distinguishes old staging, actual limited catalog shape, and privilege drift without reading app rows',async()=>{
  const db=new PGlite()
  async function apply(from,to) {
    for(const name of (await readdir(root)).filter(n=>/^\d{4}_.+\.sql$/.test(n)).sort()) {
      if (name==='0002_private_storage_bucket.sql') continue // Provider Storage is out of scope for a metadata-only PGlite fixture.
      if(Number(name.slice(0,4))>=from&&Number(name.slice(0,4))<=to)await db.exec(await readFile(new URL(name,root),'utf8'))
    }
  }
  async function readRestricted(readOnly=true) {
    await db.exec('BEGIN '+(readOnly?'READ ONLY':'READ WRITE'))
    try {
      await db.exec('SET LOCAL ROLE ayn_app_staging')
      return (await db.query(probe)).rows[0]
    } finally { await db.exec('ROLLBACK');await db.exec('RESET ROLE') }
  }
  try {
    await apply(1,37)
    await db.exec('CREATE ROLE ayn_app_staging LOGIN INHERIT; GRANT ayn_staging_iam_agenda TO ayn_app_staging')
    const old=(await db.query(probe)).rows[0]
    assert.equal(old.direct_staging_role,false)
    assert.equal(old.runtime_effective_user,old.runtime_session_user)
    assert.notEqual(old.runtime_session_user,'ayn_app_staging')
    assert.equal(old.shape_matches,false)
    assert.equal(old.relations.gis_catalog_observations,false)
    assert.equal(old.available.gisCatalogActivityCounts,false)
    await apply(38,47)
    assert.equal((await readRestricted()).pora_report_finalization_seal,false)
    await apply(48,48)
    const writeTx=await readRestricted(false)
    assert.equal(writeTx.read_only_transaction,false)
    assert.equal(writeTx.shape_matches,false)
    const exact=await readRestricted()
    assert.equal(exact.direct_staging_role,false,'SET ROLE is deliberately not an authenticated staging login')
    assert.equal(exact.runtime_effective_user,'ayn_app_staging')
    assert.equal(exact.runtime_session_user,old.runtime_session_user)
    assert.notEqual(exact.runtime_session_user,exact.runtime_effective_user)
    assert.equal(exact.shape_matches,false)
    assert.equal(exact.read_only_transaction,true)
    assert.equal(exact.immutable_relations,true)
    assert.equal(exact.pora_report_finalization_seal,true)
    await db.exec('ALTER TABLE ayn_office.pora_event_reports DISABLE TRIGGER stamp_pora_report_finalization')
    assert.equal((await readRestricted()).pora_report_finalization_seal,false)
    await db.exec('ALTER TABLE ayn_office.pora_event_reports ENABLE TRIGGER stamp_pora_report_finalization')
    await db.exec('GRANT UPDATE(finalized_at_ms) ON ayn_office.pora_event_reports TO ayn_app_staging')
    assert.equal((await readRestricted()).pora_report_finalization_seal,false)
    await db.exec('REVOKE UPDATE(finalized_at_ms) ON ayn_office.pora_event_reports FROM ayn_app_staging')
    assert.equal(exact.all_executable,true)
    assert.equal(exact.audit_bounded_insert,true)
    assert.equal(exact.campaign_binding_no_direct_insert,true)
    assert.equal(exact.cash_classification_read_only,true)
    assert.equal(exact.gis_observation_bounded_insert,true)
    assert.equal(Object.values(exact.relations).filter(Boolean).length,13)
    assert.equal(Object.values(exact.available).filter(Boolean).length,9)
    await db.exec('GRANT SELECT(actor_subject) ON ayn_office.campaign_entry_catalog_bindings TO ayn_app_staging')
    assert.equal((await readRestricted()).campaign_binding_no_direct_insert,false)
    await db.exec('REVOKE SELECT(actor_subject) ON ayn_office.campaign_entry_catalog_bindings FROM ayn_app_staging')
    await db.exec('GRANT INSERT(captured_at) ON ayn_office.gis_catalog_observations TO ayn_app_staging')
    const mutatedGrant=await readRestricted()
    assert.equal(mutatedGrant.gis_observation_bounded_insert,false)
    assert.equal(mutatedGrant.shape_matches,false)
    await db.exec('REVOKE INSERT(captured_at) ON ayn_office.gis_catalog_observations FROM ayn_app_staging; ALTER TABLE ayn_office.gis_catalog_observations DISABLE ROW LEVEL SECURITY')
    assert.equal((await readRestricted()).immutable_relations,false)
  } finally { await db.close() }
})
