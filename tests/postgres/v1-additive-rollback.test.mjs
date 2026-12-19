import { URL } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const migrations = new URL('../../database/postgres/', import.meta.url)
const baseline = '0030'
const candidate = '0036'
const staged = ['0031','0032','0033','0034','0035','0036']
const owner = 'fixture-owner'
const token = 'a'.repeat(64)
const rollback = new Error('discard candidate transaction')

async function asPriorWorker(tx) {
  await tx.exec('SET LOCAL search_path=ayn_office,pg_catalog; SET LOCAL ROLE ayn_staging_iam_agenda')
  await tx.query("SELECT set_config('ayn.subject',$1,true),set_config('ayn.session_token',$2,true),set_config('ayn.mandate',$3,true)",[owner,token,'prior-owner'])
}

// Representative legacy PostgreSQL projections and mutation columns; no new
// schema dependency and no access to a database or provider outside this process.
async function legacySnapshot(tx) {
  const actor = (await tx.query('SELECT id,workspace_id,role FROM staging_actor()')).rows
  const agenda = (await tx.query(`SELECT id,title,version::int,starts_at::text FROM agenda_entries
    WHERE workspace_id=$1 AND (visibility='office' OR owner_subject=$2) ORDER BY starts_at,id`,[actor[0].workspace_id,owner])).rows
  const finance = (await tx.query(`SELECT id,amount_idr::int,status,version FROM finance_entries
    WHERE book_kind='organization' ORDER BY id`)).rows
  return {actor,agenda,finance}
}

async function createLetter(tx,id) {
  return tx.query(`INSERT INTO secretariat_letters(workspace_id,id,direction,reference,letter_date,counterparty,subject,
    summary,created_by,updated_by) VALUES ('w1',$1,'incoming',$1,'2026-01-01','Synth counterparty','Synth letter','','prior-owner','prior-owner')
    RETURNING id`,[id])
}
async function writeAgenda(tx,title,expectedVersion,now) {
  return tx.query(`UPDATE agenda_entries SET title=$1,version=version+1,updated_by=$2,updated_at=$3
    WHERE workspace_id='w1' AND id='same-id' AND version=$4 RETURNING version::int`,[title,owner,now,expectedVersion])
}

test('0030 runtime SQL survives 0031–0036 and version rollback preserves committed data', async () => {
  const db = new PGlite()
  try {
    // 0002 uses the Supabase-managed Storage namespace and has no app-schema
    // dependencies; this continuity rehearsal does not simulate cloud Storage.
    const files = (await readdir(migrations)).filter(name=>/^\d{4}_.+\.sql$/.test(name) && !name.startsWith('0002_')).sort()
    const apply = async name => db.exec(await readFile(new URL(name,migrations),'utf8'))
    for (const file of files.filter(name=>name.slice(0,4)<=baseline)) await apply(file)
    const additions = files.filter(name=>name.slice(0,4)>baseline && name.slice(0,4)<=candidate)
    assert.deepEqual(additions.map(name=>name.slice(0,4)),staged)

    const now = Math.floor(Date.now()/1000)
    const hash = createHash('sha256').update(token).digest('hex')
    await db.transaction(async tx => {
      await tx.exec(`SET LOCAL search_path=ayn_office,pg_catalog;
        INSERT INTO workspaces(id,name) VALUES ('w1','Synthetic A'),('w2','Synthetic B');
        INSERT INTO identities VALUES ('fixture-owner','owner@example.invalid',${now}),
          ('fixture-treasurer','treasurer@example.invalid',${now}),('outside','outside@example.invalid',${now});
        INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
          VALUES ('prior-owner','fixture-owner','w1','owner',NULL,${now-60},${now+3600}),
            ('prior-submitter','fixture-treasurer','w1','treasurer','prior-owner',${now-60},${now+3600}),
            ('outside-owner','outside','w2','owner',NULL,${now-60},${now+3600});
        INSERT INTO agenda_entries(workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,
          version,created_at,updated_at,updated_by)
          VALUES ('w1','same-id','fixture-owner','office','Baseline agenda','','',${now*1000+60000},${now*1000+120000},
              'scheduled',1,${now},${now},'fixture-owner'),
            ('w2','same-id','outside','office','Outside agenda','','',${now*1000+60000},${now*1000+120000},
              'scheduled',1,${now},${now},'outside');
        INSERT INTO finance_entries(workspace_id,id,direction,amount_idr,occurred_on,memo,submitted_by,updated_by,updated_at)
          VALUES ('w1','same-id','expense',4200,'2026-01-01','Baseline expense','prior-submitter','prior-submitter',${now}),
            ('w2','same-id','expense',9000,'2026-01-01','Outside expense','outside-owner','outside-owner',${now});`)
      await tx.query('INSERT INTO sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,$3,$4)',[hash,owner,now-5,now+300])
    })

    const readLegacy = () => db.transaction(async tx => {
      await asPriorWorker(tx)
      return legacySnapshot(tx)
    })
    const before = await readLegacy()
    assert.deepEqual(before.actor,[{id:'prior-owner',workspace_id:'w1',role:'owner'}])
    assert.deepEqual(before.agenda.map(({title,version})=>({title,version})),[{title:'Baseline agenda',version:1}])
    assert.deepEqual(before.finance,[{id:'same-id',amount_idr:4200,status:'pending',version:1}])

    for (const file of additions) await apply(file)
    assert.deepEqual(await readLegacy(),before)

    await db.transaction(async tx => {
      await asPriorWorker(tx)
      assert.deepEqual((await writeAgenda(tx,'Committed by candidate',1,now+1)).rows,[{version:2}])
      assert.deepEqual((await createLetter(tx,'candidate-committed')).rows,[{id:'candidate-committed'}])
    })
    await assert.rejects(db.transaction(async tx => {
      await asPriorWorker(tx)
      assert.deepEqual((await writeAgenda(tx,'Discard candidate change',2,now+2)).rows,[{version:3}])
      assert.deepEqual((await createLetter(tx,'candidate-failed')).rows,[{id:'candidate-failed'}])
      throw rollback
    }), error => error === rollback)

    // Restore old code paths using the same PostgreSQL data/schema, not a
    // reverse DDL migration or D1 fallback. Previously committed writes remain.
    assert.deepEqual((await readLegacy()).agenda.map(({title,version})=>({title,version})),[
      {title:'Committed by candidate',version:2},
    ])
    await db.transaction(async tx => {
      await asPriorWorker(tx)
      assert.deepEqual((await writeAgenda(tx,'Prior SQL after rollback',2,now+3)).rows,[{version:3}])
      assert.deepEqual((await tx.query(`UPDATE finance_entries SET status='approved',version=version+1,updated_by='prior-owner',updated_at=$1
        WHERE workspace_id='w1' AND id='same-id' AND version=1 RETURNING status,version`,[now+3])).rows,[{status:'approved',version:2}])
      const reverted = await legacySnapshot(tx)
      assert.deepEqual(reverted.actor,before.actor)
      assert.deepEqual(reverted.finance,[{...before.finance[0],status:'approved',version:2}])
      assert.deepEqual((await tx.query('SELECT id FROM secretariat_letters')).rows,[{id:'candidate-committed'}])
    })
    assert.deepEqual((await db.query(`SELECT version::int,action FROM ayn_office.agenda_audit
      WHERE workspace_id='w1' AND agenda_id='same-id' ORDER BY version`)).rows,[
      {version:1,action:'created'},{version:2,action:'updated'},{version:3,action:'updated'},
    ])
    assert.deepEqual((await db.query(`SELECT version,status FROM ayn_office.finance_entry_audit
      WHERE workspace_id='w1' AND entry_id='same-id' ORDER BY version`)).rows,[
      {version:1,status:'pending'},{version:2,status:'approved'},
    ])
    assert.deepEqual((await db.query('SELECT workspace_id,letter_id AS id FROM ayn_office.secretariat_letter_audit')).rows,[
      {workspace_id:'w1',id:'candidate-committed'},
    ])
    assert.deepEqual((await db.query(`SELECT has_table_privilege('ayn_staging_push_runner','ayn_office.agenda_entries','UPDATE') AS can_write_agenda,
      has_table_privilege('ayn_staging_push_runner','ayn_office.finance_entries','SELECT') AS can_read_finance,
      has_table_privilege('ayn_staging_iam_agenda','ayn_office.push_demo_deliveries','INSERT') AS can_write_queue`)).rows,[
      {can_write_agenda:false,can_read_finance:false,can_write_queue:false},
    ])
  } finally {
    await db.close()
  }
})
