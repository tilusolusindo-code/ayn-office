/* global structuredClone */
import process from 'node:process'
import { URL } from 'node:url'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { PGlite } from '@electric-sql/pglite'

const base=new URL('../../database/',import.meta.url)
const migrations=async (directory)=> {
  const url=new URL(directory,base)
  const names=(await readdir(url)).filter(name=>/^\d{4}_.+\.sql$/.test(name)).sort()
  return Promise.all(names.filter(name=>directory!=='postgres/'||!name.startsWith('0002_'))
    .map(name=>readFile(new URL(name,url),'utf8')))
}

const workspace='synthetic-legacy-replay'
const wall=Math.floor(Date.now()/1000)
const earlier=wall-500
const ids={
  owner:{id:'historical-owner',subject:'owner-subject',email:'owner@example.invalid',token:'e'.repeat(64)},
  pa:{id:'historical-pa',subject:'pa-subject',email:'pa@example.invalid',token:'f'.repeat(64)},
}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const evidenceHash=rows=>hash(JSON.stringify(rows))
const ordered=(name)=>({secretariat_letters:'id',secretariat_letter_audit:'letter_id,version',
  team_task_checklist:'task_id,id',team_checklist_audit:'task_id,version',team_tasks:'id'})[name]
const recordNames=['secretariat_letters','secretariat_letter_audit','team_task_checklist','team_checklist_audit','team_tasks']

function sourceFixture(db) {
  db.exec(`INSERT INTO workspaces(id,name) VALUES ('${workspace}','Synthetic replay only');
    INSERT INTO identities VALUES ('${ids.owner.subject}','${ids.owner.email}',${earlier-60}),
      ('${ids.pa.subject}','${ids.pa.email}',${earlier-60});
    INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
      VALUES ('${ids.owner.id}','${ids.owner.subject}','${workspace}','owner',NULL,${earlier-60},${wall+2200}),
      ('${ids.pa.id}','${ids.pa.subject}','${workspace}','assistant','${ids.owner.id}',${earlier-60},${wall+1900});
    INSERT INTO secretariat_letters(workspace_id,id,direction,reference,letter_date,counterparty,subject,summary,created_by,updated_by,updated_at)
      VALUES ('${workspace}','old-letter','incoming','SYNTHETIC-001','2026-01-01','Synthetic counterparty','Synthetic subject',
      'Synthetic summary','${ids.pa.id}','${ids.pa.id}',${earlier});
    UPDATE secretariat_letters SET status='assigned',assigned_to='${ids.pa.id}',instruction='Synthetic note',version=2,
      updated_by='${ids.owner.id}',updated_at=${earlier+10} WHERE id='old-letter';
    UPDATE secretariat_letters SET status='archived',version=3,updated_by='${ids.pa.id}',updated_at=${earlier+20}
      WHERE id='old-letter';
    INSERT INTO team_tasks(id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,title,description,due_at,created_at)
      VALUES ('old-task','${ids.pa.id}','${ids.owner.id}','${ids.owner.id}','Synthetic task','',${wall+600},${earlier});`)
  // Simulate a historical wall clock only in the disposable SQLite fixture.
  // Runtime migrations and triggers remain byte-identical on both engines.
  let fixtureTime=earlier+15
  db.function('unixepoch',()=>fixtureTime)
  db.exec(`INSERT INTO team_task_checklist(task_id,id,label,created_version,actor_mandate_id)
    VALUES ('old-task','item-a','Synthetic item A',2,'${ids.owner.id}');`)
  fixtureTime+=10
  db.exec(`INSERT INTO team_task_checklist(task_id,id,label,created_version,actor_mandate_id)
    VALUES ('old-task','item-b','Synthetic item B',3,'${ids.owner.id}');`)
  fixtureTime+=10
  db.exec(`UPDATE team_task_checklist SET state='done',actor_mandate_id='${ids.pa.id}' WHERE task_id='old-task' AND id='item-a';`)
  fixtureTime+=10
  db.exec(`UPDATE team_task_checklist SET state='removed',actor_mandate_id='${ids.owner.id}' WHERE task_id='old-task' AND id='item-b';`)
}

const sqlite=new DatabaseSync(':memory:')
const pg=new PGlite()
const fieldNames=new Map()
try {
  sqlite.exec('PRAGMA foreign_keys=ON')
  for (const sql of await migrations('migrations/')) sqlite.exec(sql)
  sourceFixture(sqlite)
  assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[])
  const source=Object.fromEntries(recordNames.map(name=>{
    const fields=sqlite.prepare('PRAGMA table_info('+name+')').all().map(c=>c.name)
    fieldNames.set(name,fields)
    return [name,sqlite.prepare(`SELECT ${fields.join(',')} FROM ${name} ORDER BY ${ordered(name)}`).all().map(row=>({...row}))]
  }))
  const authoritativeHash=evidenceHash(source)
  for (const sql of await migrations('postgres/')) await pg.exec(sql)

  async function insert(tx,name,row) {
    // Static table enum from this synthetic test, never external identifiers.
    const keys=fieldNames.get(name)
    assert.ok(keys&&keys.every(key=>Object.hasOwn(row,key)))
    const r=await tx.query(`INSERT INTO ${name}(${keys.join(',')}) VALUES (${keys.map((_,i)=>'$'+(i+1)).join(',')})`,keys.map(key=>row[key]))
    assert.equal(r.affectedRows,1)
  }
  async function targetRows(tx,name) {
    const fields=fieldNames.get(name).join(',')
    return (await tx.query(`SELECT ${fields} FROM ${name} ORDER BY ${ordered(name)}`)).rows
  }
  async function actor(tx,id) {
    const m=Object.values(ids).find(item=>item.id===id)
    assert.ok(m,'Unknown fixture mandate')
    await tx.query("SELECT set_config('ayn.subject',$1,true),set_config('ayn.session_token',$2,true),set_config('ayn.mandate',$3,true)",
      [m.subject,m.token,m.id])
    assert.deepEqual((await tx.query('SELECT id,workspace_id FROM staging_actor()')).rows,[{id:m.id,workspace_id:workspace}])
  }

  async function rehearse(tx,input,expectedDigest) {
    assert.equal(evidenceHash(input),expectedDigest,'Selected source evidence changed')
    // These statements run on a fresh in-process database, not an endpoint.
    await tx.exec('SET LOCAL search_path=ayn_office,pg_catalog')
    for (const name of recordNames) assert.equal((await targetRows(tx,name)).length,0,'Nonempty target')
    await tx.query('INSERT INTO workspaces(id,name) VALUES ($1,$2)',[workspace,'Synthetic replay only'])
    for (const [index,m] of Object.values(ids).entries()) {
      await tx.query('INSERT INTO identities VALUES ($1,$2,$3)',[m.subject,m.email,earlier-60])
      await tx.query('INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [m.id,m.subject,workspace,index===0?'owner':'assistant',index===0?null:ids.owner.id,earlier-60,wall+(index===0?2200:1900)])
      await tx.query('INSERT INTO sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,epoch_seconds()-1,epoch_seconds()+120)',
        [hash(m.token),m.subject])
    }

    const [letter]=input.secretariat_letters
    const audits=input.secretariat_letter_audit
    assert.equal(input.secretariat_letters.length,1)
    assert.equal(letter.workspace_id,workspace)
    assert.ok(audits.every((r,i)=>r.workspace_id===workspace&&r.letter_id===letter.id&&r.version===i+1
      &&(i===0||r.occurred_at>=audits[i-1].occurred_at)))
    const [initial,...transitions]=audits
    const end=audits.at(-1)
    const stateFrom=(a)=>({status:a.status,assigned_to:a.assigned_to,instruction:a.instruction,
      version:a.version,updated_by:a.actor_mandate_id,updated_at:a.occurred_at})
    const original={...letter,...stateFrom(initial)}
    assert.equal(initial.status,'registered')
    assert.equal(initial.actor_mandate_id,letter.created_by)
    assert.deepEqual({...letter,...stateFrom(end)},letter)

    // Prove trigger semantics first. This witness is intentionally discarded:
    // its wall-clock timestamps must not overwrite source timestamps.
    await tx.exec('SAVEPOINT letter_transition_witness')
    await actor(tx,original.updated_by)
    await insert(tx,'secretariat_letters',original)
    for (const transition of transitions) {
      await actor(tx,transition.actor_mandate_id)
      if (transition.status==='archived') {
        const prev=audits[transition.version-2]
        assert.ok(transition.actor_mandate_id===ids.owner.id||
          (prev.status==='assigned'&&transition.actor_mandate_id===prev.assigned_to))
      } else {
        assert.equal(transition.status,'assigned')
        assert.equal(transition.actor_mandate_id,ids.owner.id)
      }
      const r=await tx.query('UPDATE secretariat_letters SET status=$1,assigned_to=$2,instruction=$3,version=$4,updated_by=$5 WHERE workspace_id=$6 AND id=$7 AND version=$8',
        [transition.status,transition.assigned_to,transition.instruction,transition.version,transition.actor_mandate_id,workspace,letter.id,transition.version-1])
      assert.equal(r.affectedRows,1)
    }
    const withoutTime=(rows,key)=>rows.map(row=>Object.fromEntries(Object.entries(row).filter(([name])=>name!==key)))
    const witnessed=await targetRows(tx,'secretariat_letter_audit')
    assert.deepEqual(withoutTime(witnessed,'occurred_at'),withoutTime(audits,'occurred_at'))
    assert.ok(witnessed.slice(1).every((row,i)=>row.occurred_at!==audits[i+1].occurred_at))
    await tx.exec('ROLLBACK TO SAVEPOINT letter_transition_witness; RELEASE SAVEPOINT letter_transition_witness')
    await insert(tx,'secretariat_letters',letter)
    assert.deepEqual(await targetRows(tx,'secretariat_letter_audit'),[end])
    for (const row of audits.slice(0,-1)) await insert(tx,'secretariat_letter_audit',row)

    const [task]=input.team_tasks
    assert.equal(input.team_tasks.length,1)
    assert.equal(task.status,'assigned')
    assert.equal(task.assignment_generation,1)
    assert.equal(task.assignee_mandate_id,ids.pa.id)
    await insert(tx,'team_tasks',{...task,version:1,updated_by_mandate_id:task.created_by_mandate_id})
    const items=new Map(input.team_task_checklist.map(row=>[row.id,row]))
    const states=new Map()
    const checklist=input.team_checklist_audit
    for (const [index,row] of checklist.entries()) {
      const item=items.get(row.item_id)
      assert.ok(item&&item.task_id===row.task_id&&row.task_id===task.id)
      assert.equal(row.version,index+2,'Only contiguous checklist-only history is modeled')
      assert.ok(row.occurred_at>=task.created_at&&(index===0||row.occurred_at>=checklist[index-1].occurred_at))
      const prior=states.get(row.item_id)??null
      assert.equal(row.previous_state,prior)
      await actor(tx,row.actor_mandate_id)
      if (prior===null) {
        assert.equal(row.state,'open')
        assert.equal(row.actor_mandate_id,ids.owner.id)
        assert.equal(row.version,item.created_version)
        await insert(tx,'team_task_checklist',{...item,state:row.state,actor_mandate_id:row.actor_mandate_id})
      } else {
        assert.ok(prior!=='removed'&&prior!==row.state)
        assert.equal(row.actor_mandate_id,row.state==='removed'?ids.owner.id:ids.pa.id)
        const r=await tx.query('UPDATE team_task_checklist SET state=$1,actor_mandate_id=$2 WHERE task_id=$3 AND id=$4 AND state=$5',
          [row.state,row.actor_mandate_id,row.task_id,row.item_id,prior])
        assert.equal(r.affectedRows,1)
      }
      states.set(row.item_id,row.state)
    }
    const createdAudit=await targetRows(tx,'team_checklist_audit')
    assert.deepEqual(withoutTime(createdAudit,'occurred_at'),withoutTime(checklist,'occurred_at'))
    assert.ok(createdAudit.every((row,i)=>row.occurred_at!==checklist[i].occurred_at))
    // Only a disposable DB owner can perform this post-trigger correction.
    // The full already-generated event and previous timestamp must match.
    for (const [i,row] of checklist.entries()) {
      const r=await tx.query(`UPDATE team_checklist_audit a SET occurred_at=$1 FROM team_tasks t JOIN mandates m ON m.id=t.assignee_mandate_id
        WHERE a.task_id=t.id AND m.workspace_id=$2 AND a.task_id=$3 AND a.item_id=$4 AND a.version=$5
          AND a.actor_mandate_id=$6 AND a.previous_state IS NOT DISTINCT FROM $7 AND a.state=$8 AND a.occurred_at=$9`,
        [row.occurred_at,workspace,row.task_id,row.item_id,row.version,row.actor_mandate_id,row.previous_state,row.state,createdAudit[i].occurred_at])
      assert.equal(r.affectedRows,1)
    }
    await tx.query("SELECT set_config('ayn.subject','',true),set_config('ayn.session_token','',true),set_config('ayn.mandate','',true)")
    await tx.query('DELETE FROM sessions WHERE id_hash IN ($1,$2)',Object.values(ids).map(m=>hash(m.token)))
    const restored=Object.fromEntries(await Promise.all(recordNames.map(async name=>[name,await targetRows(tx,name)])))
    assert.deepEqual(restored,input)
    assert.equal(evidenceHash(restored),expectedDigest)
  }

  const altered=structuredClone(source)
  altered.team_checklist_audit[1].occurred_at++
  await assert.rejects(pg.transaction(tx=>rehearse(tx,altered,authoritativeHash)),/Selected source evidence changed/)
  const badActor=structuredClone(source)
  badActor.secretariat_letter_audit[1].actor_mandate_id=ids.pa.id
  await assert.rejects(pg.transaction(tx=>rehearse(tx,badActor,evidenceHash(badActor))),/Expected values to be strictly equal/)
  const fallback=new Error('forced rollback after reconciliation')
  await assert.rejects(pg.transaction(async tx=>{await rehearse(tx,source,authoritativeHash);throw fallback}),e=>e===fallback)
  for (const name of [...recordNames,'workspaces','identities','mandates','sessions']) {
    assert.equal((await pg.query('SELECT count(*)::int AS n FROM ayn_office.'+name)).rows[0].n,0,name)
  }
  const grants=(await pg.query(`SELECT
    has_table_privilege('ayn_staging_iam_agenda','ayn_office.secretariat_letter_audit','INSERT') AS letter_write,
    has_table_privilege('ayn_staging_iam_agenda','ayn_office.team_checklist_audit','UPDATE') AS checklist_retime`)).rows[0]
  assert.deepEqual(grants,{letter_write:false,checklist_retime:false})
  await pg.transaction(tx=>rehearse(tx,source,authoritativeHash))
  assert.equal((await pg.query('SELECT count(*)::int AS n FROM ayn_office.sessions')).rows[0].n,0)
  if(process.env.AYN_SYNTH_HISTORY_PROOF==='1')process.stdout.write('AYN_HISTORY_RECEIPT '+JSON.stringify({kind:'operational-timestamps',tables:recordNames.filter(name=>name!=='team_tasks')})+'\n')
  process.stdout.write('Verified bounded operational replay: letter/disposition + checklist audit exact timestamps and digest; unauthorized actor, altered evidence, and rollback checked.\n')
} finally {
  sqlite.close()
  await pg.close()
}
