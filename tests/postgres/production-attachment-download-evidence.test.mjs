import { URL } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const dir = new URL('../../database/postgres/', import.meta.url)
const proposal = new URL('proposals/', dir)
const digest = createHash('sha256').update('synthetic bytes').digest('hex')
const session = 'd'.repeat(64)
const sessionHash = createHash('sha256').update(session).digest('hex')
const localRollback = new Error('discard synthetic fixture')

test('verifies only current clean evidence with a matching committed domain reference', async () => {
  const db = new PGlite()
  try {
    // Storage DDL 0002 is Supabase-managed. This test intentionally uses no bucket.
    for (const name of (await readdir(dir)).filter(name=>/^\d{4}_.+\.sql$/.test(name) && !name.startsWith('0002_')).sort()) {
      await db.exec(await readFile(new URL(name,dir),'utf8'))
    }
    for (const name of ['production_attachment_admission.sql','production_attachment_download_evidence.sql']) {
      await db.exec(await readFile(new URL(name,proposal),'utf8'))
    }
    const key = { task:randomUUID(), finance:'finance/'+randomUUID(), archive:'archive/'+randomUUID() }
    const orphan = 'archive/'+randomUUID()
    const now = Math.floor(Date.now()/1000)
    const windowStart = new Date(Date.now()-60_000).toISOString()
    const policy = 'synthetic-scan-retention-v1'
    const size = 15
    await assert.rejects(db.transaction(async tx => {
      await tx.exec(`SET LOCAL search_path=ayn_office,pg_catalog;
        INSERT INTO workspaces(id,name) VALUES ('w','Synthetic A'),('w2','Synthetic B');
        INSERT INTO identities VALUES ('owner','owner@example.invalid',${now}),('pa','pa@example.invalid',${now});
        INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
          VALUES ('o','owner','w','owner',NULL,${now-60},${now+86400}),
            ('p','pa','w','assistant','o',${now-60},${now+3600});
        INSERT INTO team_tasks(id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,title,description,due_at,created_at)
          VALUES ('t','p','o','o','Synthetic task','',${now+600},${now});
        INSERT INTO finance_entries(workspace_id,id,direction,amount_idr,occurred_on,memo,submitted_by,updated_by,updated_at,kind)
          VALUES ('w','expense','expense',100,'2026-01-02','Synthetic expense','p','p',${now},'reimbursement');
        INSERT INTO secretariat_document_versions(workspace_id,id,version,kind,category,confidentiality,title,content,status,actor_mandate_id,created_at)
          VALUES ('w','d',1,'document','minutes','office','Synthetic notes','Synthetic text','draft','p',${now});`)
      await tx.query('INSERT INTO sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,$3,$4)',
        [sessionHash,'pa',now-5,now+300])
      await tx.query("SELECT set_config('ayn.subject','pa',true),set_config('ayn.session_token',$1,true),set_config('ayn.mandate','p',true)",[session])
      await tx.query(`INSERT INTO team_task_attachments(id,task_id,author_mandate_id,assignment_generation,
        name,content_type,size,digest,object_key,created_at) VALUES ('ta','t','p',1,'f.txt','text/plain',$1,$2,$3,$4)`,
        [size,digest,key.task,now])
      await tx.query(`INSERT INTO finance_proofs(workspace_id,entry_id,uploader_mandate_id,name,content_type,
        byte_count,digest,storage_key,uploaded_at) VALUES ('w','expense','p','f.pdf','application/pdf',$1,$2,$3,$4)`,
        [size,digest,key.finance,now])
      await tx.query(`INSERT INTO archive_attachments(workspace_id,target_id,kind,id,document_id,version,
        uploader_mandate_id,name,content_type,byte_count,digest,storage_key,uploaded_at)
        VALUES ('w','d','document','a','d',1,'p','f.txt','text/plain',$1,$2,$3,$4)`,
        [size,digest,key.archive,now])
      const verify = async (domain,k,w='w',d=digest,n=size,p=policy,min=windowStart) =>
        (await tx.query('SELECT ayn_attachment_gate.verify_clean_reference($1,$2,$3,$4,$5,$6,$7) AS ok',[domain,w,k,d,n,p,min])).rows[0].ok
      for (const [domain,k] of Object.entries(key)) assert.equal(await verify(domain,k),false)
      for (const k of [...Object.values(key),orphan]) {
        const id=randomUUID()
        assert.equal((await tx.query('SELECT ayn_attachment_gate.reserve($1,$2,$3,$4) AS ok',[id,'scanner-'+k,'w',size])).rows[0].ok,true)
        assert.equal((await tx.query('SELECT ayn_attachment_gate.register_clean($1,$2,$3,$4,$5,$6,$7) AS ok',
          [id,'scanner-'+k,'w',k,digest,size,policy])).rows[0].ok,true)
      }
      for (const [domain,k] of Object.entries(key)) {
        assert.equal(await verify(domain,k),true,domain)
        assert.equal(await verify(domain,k,'w2'),false)
        assert.equal(await verify(domain,k,'w','1'.repeat(64)),false)
        assert.equal(await verify(domain,k,'w',digest,1),false)
        assert.equal(await verify(domain,k,'w',digest,size,'stale-policy'),false)
        assert.equal(await verify(domain,k,'w',digest,size,policy,new Date(Date.now()+60_000).toISOString()),false)
        assert.equal(await verify('invalid',k),false)
      }
      assert.equal(await verify('archive',orphan),false)
      assert.equal(await verify('archive',key.finance),false)
      await tx.query('UPDATE ayn_attachment_gate.clean_provenance SET verified_at=statement_timestamp()-interval \'2 hours\' WHERE object_key=$1',[key.archive])
      assert.equal(await verify('archive',key.archive),false)
      throw localRollback
    }), error => error === localRollback)
    assert.equal((await db.query('SELECT count(*)::int AS n FROM ayn_attachment_gate.clean_provenance')).rows[0].n,0)
    await db.exec('CREATE ROLE fixture_untrusted NOLOGIN; SET ROLE fixture_untrusted')
    await assert.rejects(db.query('SELECT ayn_attachment_gate.verify_clean_reference($1,$2,$3,$4,$5,$6,$7)',
      ['archive','w',key.archive,digest,size,policy,windowStart]), error => error.code==='42501')
  } finally {
    await db.close()
  }
})
