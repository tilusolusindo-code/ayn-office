import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { URL } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

const dir = new URL('../../database/postgres/',import.meta.url)
const session = 'b'.repeat(64)
const hash = createHash('sha256').update(session).digest('hex')
const fixtureRollback = new Error('discard disposable fixtures')

test('reports only aged, known private orphan candidates and never mutates Storage',async()=>{
 const db = new PGlite()
 try {
  for (const name of (await readdir(dir)).filter(name=>/^\d{4}_.+\.sql$/.test(name)&&!name.startsWith('0002_')).sort()) {
   await db.exec(await readFile(new URL(name,dir),'utf8'))
  }
  // Only the metadata shape needed for a local Storage double, never a real bucket.
  await db.exec(`CREATE SCHEMA storage;
    CREATE TABLE storage.objects (
     bucket_id text NOT NULL,name text NOT NULL,created_at timestamptz,updated_at timestamptz,PRIMARY KEY(bucket_id,name)
    );
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;`)
  for (const name of ['production_attachment_admission.sql','production_attachment_orphan_review.sql']) {
   await db.exec(await readFile(new URL('proposals/'+name,dir),'utf8'))
  }
  const now=Date.now()
  const epoch=Math.floor(now/1000)
  const old=new Date(now-3*86400000).toISOString()
  const older=new Date(now-4*86400000).toISOString()
  const before=new Date(now-2*86400000).toISOString()
  const fresh=new Date(now-30_000).toISOString()
  const exactDigest='a'.repeat(64)
  const mismatchedReferenceDigest='c'.repeat(64)
  const policy='fixture-retention-v1'
  const k={
   task:randomUUID(),finance:'finance/'+randomUUID(),archive:'archive/'+randomUUID(),
   first:'archive/'+randomUUID(),second:'finance/'+randomUUID(),
   recentlyUpdated:'archive/'+randomUUID(),wrongBucket:'archive/'+randomUUID(),
   wrongPolicy:'archive/'+randomUUID(),otherWorkspace:'archive/'+randomUUID(),
   newProvenance:'archive/'+randomUUID(),noObject:'archive/'+randomUUID(),
   noProvenance:'archive/'+randomUUID(),
  }
  await assert.rejects(db.transaction(async tx=>{
   await tx.exec(`SET LOCAL search_path=ayn_office,pg_catalog;
    INSERT INTO workspaces(id,name) VALUES ('w','Synthetic A'),('other','Synthetic B');
    INSERT INTO identities VALUES ('fixture-owner','owner@example.invalid',${epoch}),('fixture-pa','pa@example.invalid',${epoch});
    INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
    VALUES ('o','fixture-owner','w','owner',NULL,${epoch-60},${epoch+3600}),
     ('p','fixture-pa','w','assistant','o',${epoch-60},${epoch+1800});
    INSERT INTO team_tasks(id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,title,description,due_at,created_at)
    VALUES ('task','p','o','o','Synthetic task','',${epoch+600},${epoch});
    INSERT INTO finance_entries(workspace_id,id,direction,amount_idr,occurred_on,memo,submitted_by,updated_by,updated_at,kind)
    VALUES ('w','expense','expense',100,'2026-01-02','Synthetic expense','p','p',${epoch},'reimbursement');
    INSERT INTO secretariat_document_versions(workspace_id,id,version,kind,category,confidentiality,title,content,status,actor_mandate_id,created_at)
    VALUES ('w','d',1,'document','minutes','office','Synthetic note','Synthetic text','draft','p',${epoch});`)
   await tx.query('INSERT INTO sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,$3,$4)',[hash,'fixture-pa',epoch-5,epoch+300])
   await tx.query("SELECT set_config('ayn.subject','fixture-pa',true),set_config('ayn.session_token',$1,true),set_config('ayn.mandate','p',true)",[session])
   await tx.query(`INSERT INTO team_task_attachments(id,task_id,author_mandate_id,assignment_generation,
      name,content_type,size,digest,object_key,created_at) VALUES ('attachment','task','p',1,'f.txt','text/plain',10,$1,$2,$3)`,
    [mismatchedReferenceDigest,k.task,epoch])
   await tx.query(`INSERT INTO finance_proofs(workspace_id,entry_id,uploader_mandate_id,name,content_type,byte_count,digest,storage_key,uploaded_at)
      VALUES ('w','expense','p','f.pdf','application/pdf',10,$1,$2,$3)`,[exactDigest,k.finance,epoch])
   await tx.query(`INSERT INTO archive_attachments(workspace_id,target_id,kind,id,document_id,version,uploader_mandate_id,
      name,content_type,byte_count,digest,storage_key,uploaded_at)
      VALUES ('w','d','document','a','d',1,'p','f.txt','text/plain',10,$1,$2,$3)`,[exactDigest,k.archive,epoch])
   for(const [kind,key] of Object.entries(k)){
    const created=kind==='first'?older:old
    if(kind!=='noObject') await tx.query('INSERT INTO storage.objects VALUES ($1,$2,$3,$4)',[
     kind==='wrongBucket'?'other-private':'ayn-office-private',key,created,kind==='recentlyUpdated'?fresh:created,
    ])
    if(kind==='noProvenance') continue
    const reservation=randomUUID()
    await tx.query('INSERT INTO ayn_attachment_gate.reservations VALUES ($1,$2,$3,$4,10)',[
     reservation,'fixture-scanner',kind==='otherWorkspace'?'other':'w',created,
    ])
    await tx.query('INSERT INTO ayn_attachment_gate.clean_provenance VALUES ($1,$2,$3,$4,$5)',[
     key,reservation,exactDigest,kind==='newProvenance'?fresh:created,kind==='wrongPolicy'?'expired-policy':policy,
    ])
   }
   const select=(space='w',cutoff=before,limit=50)=>tx.query(
    'SELECT * FROM ayn_attachment_gate.orphan_review_candidates($1,$2,$3,$4)',[space,policy,cutoff,limit])
   assert.deepEqual((await select()).rows.map(x=>x.object_key),[k.first,k.second])
   assert.deepEqual((await select('w',before,1)).rows.map(x=>x.object_key),[k.first])
   assert.deepEqual((await select('other')).rows.map(x=>x.object_key),[k.otherWorkspace])
   const count=(await tx.query('SELECT count(*)::int AS n FROM storage.objects')).rows[0].n
   assert.equal(count,Object.keys(k).length-1)
   const exact=(await tx.query('SELECT count(*)::int AS n FROM team_task_attachments WHERE object_key=$1',[k.task])).rows[0].n
   assert.equal(exact,1)
   throw fixtureRollback
  }),error=>error===fixtureRollback)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM storage.objects')).rows[0].n,0)
  const request='SELECT * FROM ayn_attachment_gate.orphan_review_candidates($1,$2,$3,$4)'
  await assert.rejects(db.query(request,['w',policy,fresh,50]),error=>error.code==='22023')
  await assert.rejects(db.query(request,['w',policy,before,51]),error=>error.code==='22023')
  await db.exec('CREATE ROLE ordinary NOLOGIN; SET ROLE ordinary')
  await assert.rejects(db.query(request,['w',policy,before,50]),error=>error.code==='42501')
  await db.exec(`RESET ROLE; GRANT USAGE ON SCHEMA ayn_attachment_gate,ayn_office,storage TO ordinary;
    GRANT SELECT ON ayn_attachment_gate.clean_provenance,ayn_attachment_gate.reservations,
      ayn_office.team_task_attachments,ayn_office.finance_proofs,ayn_office.archive_attachments,storage.objects TO ordinary;
    GRANT EXECUTE ON FUNCTION ayn_attachment_gate.orphan_review_candidates(text,text,timestamptz,integer) TO ordinary;
    SET ROLE ordinary;`)
  await assert.rejects(db.query(request,['w',policy,before,50]),
   error=>error.code==='42501'&&error.message.includes('complete reference visibility'))
 } finally {await db.close()}
})
