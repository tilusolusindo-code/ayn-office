import { URL } from 'node:url'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const schema=await readFile(new URL('../../database/postgres/proposals/history_timestamp_archive.sql',import.meta.url),'utf8')
const s='ayn_history_archive'
const fixtureAudit=(src)=> {
  src.exec(`CREATE TABLE letter_audit (workspace_id TEXT,letter_id TEXT,version INTEGER,actor_mandate_id TEXT,
    assigned_to TEXT,status TEXT,instruction TEXT,occurred_at INTEGER);
  CREATE TABLE checklist_audit (workspace_id TEXT,task_id TEXT,item_id TEXT,version INTEGER,actor_mandate_id TEXT,
    previous_state TEXT,state TEXT,occurred_at INTEGER);
  INSERT INTO letter_audit VALUES
    ('office','letter',1,'pa',NULL,'registered','',1700000021),
    ('office','letter',2,'owner','pa','assigned','Synthetic follow-up',1700000021),
    ('office','letter',3,'pa','pa','archived','Synthetic follow-up',1700000229);
  INSERT INTO checklist_audit VALUES
    ('office','task','item',2,'owner',NULL,'open',1700000111),
    ('office','task','item',4,'pa','open','done',1700000181),
    ('office','task','item',6,'owner','done','removed',1700000201)`)
}
const init=(tx)=>tx.exec(`INSERT INTO ${s}.source_batches VALUES ('b','${'c'.repeat(64)}'),('other-batch','${'d'.repeat(64)}');
  INSERT INTO ${s}.workspace_scopes VALUES ('b','office'),('b','other'),('other-batch','office');
  INSERT INTO ${s}.mandate_refs VALUES ('b','office','owner'),('b','office','pa'),('b','other','different-scope');
  INSERT INTO ${s}.letter_refs VALUES ('b','office','letter');
  INSERT INTO ${s}.checklist_item_refs VALUES ('b','office','task','item')`)
async function archive(tx,name,sourceRows) {
  const keys=Object.keys(sourceRows[0])
  const placeholders=keys.map((_,i)=>'$'+(i+2)).join(',')
  for (const row of sourceRows) {
    await tx.query(`INSERT INTO ${s}.${name}(batch_id,${keys.join(',')}) VALUES ($1,${placeholders})`,['b',...Object.values(row)])
  }
}
const read=(tx,name,keys)=>tx.query(`SELECT ${keys.join(',')} FROM ${s}.${name}
  WHERE batch_id='b' ORDER BY version`)

test('same timestamps and source versions survive snapshot archive and rollback',async()=>{
  const db=new PGlite()
  const sqlite=new DatabaseSync(':memory:')
  try {
    fixtureAudit(sqlite)
    await db.exec(schema)
    const rollback=new Error('force archive rollback')
    const load=async tx=>{
      await init(tx)
      for (const name of ['letter_audit','checklist_audit']) {
        const expected=sqlite.prepare('SELECT * FROM '+name+' ORDER BY version').all().map(row=>({...row}))
        await archive(tx,name,expected)
        assert.deepEqual((await read(tx,name,Object.keys(expected[0]))).rows,expected)
      }
    }
    await assert.rejects(db.transaction(async tx=>{await load(tx);throw rollback}),error=>error===rollback)
    for (const name of ['source_batches','letter_audit','checklist_audit']) {
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM ${s}.${name}`)).rows[0].n,0)
    }
    await db.transaction(load)
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM ${s}.letter_audit`)).rows[0].n,3)
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM ${s}.checklist_audit`)).rows[0].n,3)
  } finally {
    sqlite.close()
    await db.close()
  }
})

test('scope, source case/version and actor are constrained; role and mutations denied',async()=>{
  const db=new PGlite()
  try {
    await db.exec(schema)
    await init(db)
    const createLetter=`INSERT INTO ${s}.letter_audit VALUES ($1,'office','letter',1,$2,NULL,'registered','',100)`
    await assert.rejects(db.query(createLetter,['b','different-scope']),{code:'23503'})
    await assert.rejects(db.query(createLetter,['other-batch','owner']),{code:'23503'})
    await db.query(createLetter,['b','owner'])
    await assert.rejects(db.query(createLetter,['b','owner']),{code:'23505'})
    await assert.rejects(db.exec(`INSERT INTO ${s}.checklist_audit VALUES
      ('b','office','task','unknown',2,'owner',NULL,'open',100)`),{code:'23503'})
    await assert.rejects(db.exec(`UPDATE ${s}.letter_audit SET occurred_at=200`),{code:'55000'})
    await assert.rejects(db.exec(`DELETE FROM ${s}.letter_audit`),{code:'55000'})
    await assert.rejects(db.exec(`TRUNCATE ${s}.source_batches CASCADE`),{code:'55000'})
    await db.exec('CREATE ROLE ayn_staging_iam_agenda NOLOGIN; SET ROLE ayn_staging_iam_agenda')
    await assert.rejects(db.exec(`SELECT * FROM ${s}.letter_audit`),{code:'42501'})
    await assert.rejects(db.exec(`INSERT INTO ${s}.workspace_scopes VALUES ('b','quietly-add')`),{code:'42501'})
  } finally {
    await db.close()
  }
})
