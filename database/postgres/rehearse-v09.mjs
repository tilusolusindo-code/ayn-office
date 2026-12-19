import console from 'node:console'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { URL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { PGlite } from '@electric-sql/pglite'
import { checkPrivateAssetParity } from './check-private-asset-parity.mjs'

const d1Migrations=new URL('../migrations/',import.meta.url)
const pgMigrations=new URL('./',import.meta.url)
const rollback=new Error('synthetic rollback checkpoint')
const time=Math.floor(Date.now()/1000)
const fixtureToken='b'.repeat(64)
const fixtureHash=createHash('sha256').update(fixtureToken).digest('hex')
const objects={
  '9d000000-0000-4000-8000-000000000001':'Synthetic task file',
  'finance/9d000000-0000-4000-8000-000000000002':'%PDF-1.4 synthetic proof',
  'archive/9d000000-0000-4000-8000-000000000003':'Synthetic draft attachment',
}
const [teamKey,financeKey,archiveKey]=Object.keys(objects)
const sha=(key)=>createHash('sha256').update(objects[key]).digest('hex')
const size=(key)=>objects[key].length

// Explicit allowlist: no existing workspace, login state, provider credentials or queues ever opened.
const orderedTables=['workspaces','identities','mandates','agenda_entries','team_tasks','team_task_attachments',
  'finance_entries','finance_proofs','secretariat_document_versions','archive_attachments','cms_draft_revisions',
  'commerce_demo_gifts','commerce_demo_orders']
const projections={
  team:`SELECT m.workspace_id AS "workspaceId",a.task_id AS "parentId",a.id AS "recordId",a.object_key AS key,a.size,a.digest AS sha256
    FROM team_task_attachments a JOIN team_tasks t ON t.id=a.task_id JOIN mandates m ON m.id=t.assignee_mandate_id`,
  finance:`SELECT workspace_id AS "workspaceId",entry_id AS "parentId",entry_id AS "recordId",storage_key AS key,byte_count AS size,digest AS sha256
    FROM finance_proofs`,
  archive:`SELECT workspace_id AS "workspaceId",target_id AS "parentId",id AS "recordId",storage_key AS key,byte_count AS size,
    digest AS sha256,kind,CAST(version AS INTEGER) AS version FROM archive_attachments`,
}
const seed=(db)=>{
  db.exec(`INSERT INTO workspaces(id,name) VALUES ('synthetic-v09','Synthetic V0.9');
    INSERT INTO identities VALUES ('synthetic-owner','owner@example.invalid',${time}),('synthetic-pa','pa@example.invalid',${time});
    INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
      ('fixture-owner','synthetic-owner','synthetic-v09','owner',NULL,${time-120},${time+3600}),
      ('fixture-pa','synthetic-pa','synthetic-v09','assistant','fixture-owner',${time-120},${time+1200});
    INSERT INTO sessions(id_hash,subject,started_at,expires_at) VALUES ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','synthetic-owner',${time-60},${time+1000});
    INSERT INTO push_demo_devices VALUES ('old-fixture-device','synthetic-owner','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',${time-60});
    INSERT INTO agenda_entries VALUES ('synthetic-v09','agenda-fixture','synthetic-owner','office','Synthetic agenda','','',
      ${(time+300)*1000},${(time+500)*1000},'scheduled',1,${time},${time},'synthetic-owner');
    INSERT INTO team_tasks(id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,title,description,due_at,created_at)
      VALUES ('task-fixture','fixture-pa','fixture-owner','fixture-owner','Synthetic task','',${time+600},${time});
    INSERT INTO finance_entries(workspace_id,id,direction,amount_idr,occurred_on,memo,submitted_by,updated_by,updated_at,kind)
      VALUES ('synthetic-v09','expense-fixture','expense',19300,'2026-01-02','Synthetic expense','fixture-pa','fixture-pa',${time},'reimbursement');
    INSERT INTO secretariat_document_versions(workspace_id,id,version,kind,category,confidentiality,title,content,status,actor_mandate_id,created_at)
      VALUES ('synthetic-v09','document-fixture',1,'document','minutes','office','Synthetic notes','Synthetic text','draft','fixture-pa',${time});
    INSERT INTO cms_draft_revisions VALUES ('synthetic-v09','cms-fixture',1,'synthetic','Synthetic editorial','Synthetic text','draft',NULL,'fixture-pa',${time});
    INSERT INTO commerce_demo_gifts VALUES ('synthetic-v09','credit-fixture',50,'fixture-owner',${time});
    INSERT INTO commerce_demo_orders VALUES ('synthetic-v09','order-fixture','credit-fixture',
      '[{"sku":"workshop","quantity":1,"unitCredits":40}]',40,'fixture-pa',${time});`)
  db.prepare(`INSERT INTO team_task_attachments(id,task_id,author_mandate_id,assignment_generation,name,content_type,size,digest,object_key,created_at)
    VALUES('attachment-fixture','task-fixture','fixture-pa',1,'team.txt','text/plain',?,?,?,?)`).run(size(teamKey),sha(teamKey),teamKey,time)
  db.prepare(`INSERT INTO finance_proofs(workspace_id,entry_id,uploader_mandate_id,name,content_type,byte_count,digest,storage_key,uploaded_at)
    VALUES('synthetic-v09','expense-fixture','fixture-pa','finance.pdf','application/pdf',?,?,?,?)`).run(size(financeKey),sha(financeKey),financeKey,time)
  db.prepare(`INSERT INTO archive_attachments(workspace_id,target_id,kind,id,document_id,version,uploader_mandate_id,
    name,content_type,byte_count,digest,storage_key,uploaded_at)
    VALUES('synthetic-v09','document-fixture','document','archive-fixture','document-fixture',1,'fixture-pa','archive.txt','text/plain',?,?,?,?)`)
    .run(size(archiveKey),sha(archiveKey),archiveKey,time)
}
const quote=(value)=>'"'+value.replaceAll('"','""')+'"'
const canonical=(rows)=>rows.map(row=>JSON.stringify(Object.values(row))).sort()
const cells=(names,table)=>names.map(name=>name==='items_json'
  ?`CAST(${quote(name)} AS TEXT) AS ${quote(name)}`:`CAST(${table}.${quote(name)} AS TEXT) AS ${quote(name)}`).join(',')
const canonicalJson=(rows,names)=>canonical(rows.map(row=>{
  if (names.includes('items_json')) {
    const items=JSON.parse(row.items_json).map(({sku,quantity,unitCredits})=>({sku,quantity,unitCredits}))
    return {...row,items_json:JSON.stringify(items)}
  }
  return row
}))
const root=await mkdtemp(join(tmpdir(),'ayn-v09-rehearsal-'))
const source=new DatabaseSync(':memory:')
const target=new PGlite()

try {
  source.exec('PRAGMA foreign_keys=ON')
  for (const name of (await readdir(d1Migrations)).filter(n=>n.endsWith('.sql')).sort()) {
    source.exec(await readFile(new URL(name,d1Migrations),'utf8'))
  }
  seed(source)
  assert.equal(source.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
  assert.deepEqual(source.prepare('PRAGMA foreign_key_check').all(),[])
  for (const name of (await readdir(pgMigrations)).filter(n=>/^\d{4}_.+\.sql$/.test(n)&&!n.startsWith('0002_')).sort()) {
    await target.exec(await readFile(new URL(name,pgMigrations),'utf8'))
  }
  const snapshot=Object.fromEntries(orderedTables.map(name=>{
    const columns=source.prepare('PRAGMA table_info('+quote(name)+')').all().map(c=>c.name)
    return [name,{columns,rows:source.prepare('SELECT '+cells(columns,name)+' FROM '+quote(name)).all()}]
  }))
  const sourceDir=join(root,'source')
  const sourceJson=join(root,'source.json')
  await mkdir(sourceDir)
  for (const [key,bytes] of Object.entries(objects)) {
    const path=join(sourceDir,key)
    await mkdir(dirname(path),{recursive:true})
    await writeFile(path,bytes)
  }
  await writeFile(sourceJson,JSON.stringify(Object.fromEntries(Object.entries(projections).map(([kind,sql])=>[kind,source.prepare(sql).all()]))))

  async function attempt(dest,fail) {
    await mkdir(dest)
    try {
      return await target.transaction(async tx=>{
        await tx.exec('SET LOCAL search_path=ayn_office,pg_catalog')
        for (const [name,{columns,rows}] of Object.entries(snapshot)) {
          const names=name==='commerce_demo_gifts'?[...columns,'remaining']:columns
          const placeholders=names.map((column,i)=>'$'+(i+1)+(column==='items_json'?'::text::jsonb':''))
          const command=`INSERT INTO ${quote(name)} (${names.map(quote).join(',')}) VALUES (${placeholders.join(',')})`
          if (name==='finance_proofs') {
            // The runtime trigger intentionally denies unscoped writes, even by the rehearsal owner.
            // This short-lived target-only identity proof uses synthetic credentials and is not imported.
            await tx.query("INSERT INTO sessions(id_hash,subject,started_at,expires_at) VALUES($1,'synthetic-pa',epoch_seconds()-1,epoch_seconds()+120)",[fixtureHash])
            await tx.query("SELECT set_config('ayn.subject','synthetic-pa',true),set_config('ayn.session_token',$1,true),set_config('ayn.mandate','fixture-pa',true)",[fixtureToken])
          }
          for (const row of rows) await tx.query(command,name==='commerce_demo_gifts'?[...Object.values(row),row.credits]:Object.values(row))
          if (name==='finance_proofs') {
            await tx.query("SELECT set_config('ayn.subject','',true),set_config('ayn.session_token','',true),set_config('ayn.mandate','',true)")
            await tx.query('DELETE FROM sessions WHERE id_hash=$1',[fixtureHash])
          }
          assert.deepEqual(canonicalJson((await tx.query(`SELECT ${cells(columns,name)} FROM ${quote(name)}`)).rows,columns),
            canonicalJson(rows,columns),name)
        }
        assert.equal((await tx.query('SELECT remaining FROM commerce_demo_gifts')).rows[0].remaining,10)
        const manifests={}
        for (const [kind,sql] of Object.entries(projections)) manifests[kind]=(await tx.query(sql)).rows
        const targetJson=join(root,'target.json')
        await writeFile(targetJson,JSON.stringify(manifests))
        for (const key of Object.keys(objects)) {
          const path=join(dest,key)
          await mkdir(dirname(path),{recursive:true})
          await copyFile(join(sourceDir,key),path)
        }
        const parity=await checkPrivateAssetParity(sourceJson,sourceDir,targetJson,dest)
        assert.equal(parity.status,'match')
        if (fail) throw rollback
        return parity
      })
    } catch(error) {
      try { await rm(dest,{recursive:true,force:true}) } finally { await rm(join(root,'target.json'),{force:true}) }
      throw error
    }
  }

  const failedDir=join(root,'rollback-target')
  await assert.rejects(attempt(failedDir,true),error=>error===rollback)
  await assert.rejects(readdir(failedDir),{code:'ENOENT'})
  for (const name of orderedTables) {
    const after=(await target.query('SELECT COUNT(*)::int AS count FROM ayn_office.'+quote(name))).rows[0]
    assert.equal(after.count,0,name)
  }
  const parity=await attempt(join(root,'commit-target'),false)
  for (const name of ['sessions','push_demo_devices','push_demo_deliveries','push_browser_subscriptions','google_calendar_connections']) {
    assert.equal((await target.query('SELECT COUNT(*)::int AS count FROM ayn_office.'+quote(name))).rows[0].count,0,name)
  }
  for (const [name,{columns,rows}] of Object.entries(snapshot)) {
    assert.deepEqual(canonical(source.prepare('SELECT '+cells(columns,name)+' FROM '+quote(name)).all()),canonical(rows))
  }
  assert.equal(source.prepare('SELECT COUNT(*) AS count FROM push_demo_devices').get().count,1)
  console.log(JSON.stringify({status:'verified',tables:Object.fromEntries(Object.entries(snapshot).map(([k,v])=>[k,v.rows.length])),
    objects:parity.target.objects,creditsRemaining:10,sourceUnchanged:true,rollbackDatabaseAndFiles:true,requiresNewSessionAndOptIn:true},null,2))
} finally {
  try {source.close();await target.close()} finally {await rm(root,{recursive:true,force:true})}
}
