import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {describe,expect,it} from 'vitest'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import {attachmentStore} from '../../apps/api/src/attachment-store'
import type {WorkerBindings} from '../../apps/api/src/env'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
// @ts-expect-error plain ESM tool without type declarations
import {reconcile,supabaseReader} from '../../tools/release/reconcile-passive-storage.mjs'

/**
 * Opt-in live check of the read-only manifest reconciliation tool, with the passive gateway, against the dedicated private Storage project.
 * The Worker, policy and PostgreSQL schema are the real code (PGlite); only the Storage is real Supabase.
 * Skipped unless AYN_LIVE_STORAGE=1. Synthetic bytes only; every object it writes is removed afterwards.
 * Refuses the staging project. Required: SUPABASE_PROJECT_REF, SUPABASE_STORAGE_SECRET_KEY (sb_secret_...).
 */
const stagingRef='nscbitmsewmixfcojaka'
const live=process.env.AYN_LIVE_STORAGE==='1'
const project=process.env.SUPABASE_PROJECT_REF??''
const secret=process.env.SUPABASE_STORAGE_SECRET_KEY??''
const origin='http://127.0.0.1:4010'
const first='ad400000-0000-4000-8000-000000000001'
const doc='ad400000-0000-4000-8000-000000000004',confidential='ad400000-0000-4000-8000-000000000005'
const sample='Notula sintetis rapat AYN (uji Storage nyata).\nTindak lanjut diperlukan.\n'
const role=(who:string)=>'live-recon-mandate-'+who
const token=(who:string)=>(who==='owner'?'4':who==='pa'?'5':'6').repeat(64)
const mail=(who:string)=>who+'@example.invalid'

describe.skipIf(!live)('manifest reconciliation on dedicated private Supabase Storage (live, synthetic)',()=>{
  it('refuses staging and missing configuration',()=>{
    expect(project).not.toBe(stagingRef)
    expect(project).toMatch(/^[a-z0-9]{20}$/)
    expect(secret).toMatch(/^sb_secret_/)
  })

  it('reports a healthy manifest clean, then flags a tampered and a missing object without leaking keys',async()=>{
    const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64),
      AYN_HYPERDRIVE:{connectionString:'isolated-fixture'},ATTACHMENT_PROVIDER:'supabase',
      SUPABASE_PROJECT_REF:project,SUPABASE_STORAGE_SECRET_KEY:secret}
    const written:string[]=[]
    const recording:typeof fetch=async(input,init)=>{
      const req=new Request(input,init)
      if(req.method==='POST'){
        const key=new URL(req.url).pathname.split('/ayn-office-private/')[1]
        if(key)written.push(key)
      }
      return fetch(req)
    }
    const db=new PGlite()
    const now=Math.floor(Date.now()/1000)
    try {
      for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
        '0009_staging_iam_agenda_role','0018_pora_report_metadata','0022_staging_request_scope','0032_secretariat_documents',
        '0033_archive_attachments','proposals/passive_archive_gateway']){
        await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
      }
      await db.exec("INSERT INTO ayn_office.workspaces VALUES ('live-recon-office','Private live fixture'),('other-recon-office','Other')")
      for(const who of ['owner','pa','outsider']){
        await db.query('INSERT INTO ayn_office.identities VALUES($1,$2,1)',[who,mail(who)])
        await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)',
          [await hashToken(token(who)),who,now+3600])
        await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
          VALUES($1,$2,$3,$4,$5,1,$6)`,[role(who),who,who==='outsider'?'other-recon-office':'live-recon-office',
          who==='pa'?'assistant':'owner',who==='pa'?role('owner'):null,now+3600])
      }
      await db.query(`INSERT INTO ayn_office.secretariat_document_versions
        (workspace_id,id,version,kind,category,confidentiality,title,content,status,actor_mandate_id)
        VALUES('live-recon-office',$1,1,'document','general','office','Synthetic office','Fixture text','draft',$3),
        ('live-recon-office',$2,1,'document','general','confidential','Synthetic confidential','Fixture text','draft',$3)`,
        [doc,confidential,role('owner')])
      await db.exec('SET ROLE ayn_staging_iam_agenda')
      const worker=createPostgresStaging(async assertion=>['owner','pa','outsider'].includes(assertion??'')
        ?{subject:assertion!,email:mail(assertion!),expiresAt:now+3600}:undefined,
        ()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}}),
        undefined,recording,'development',{passiveArchiveGateway:true})
      const send=(who:string,suffix='',body?:FormData,parent=doc)=>
        worker.fetch(new Request(origin+'/api/v1/secretariat/'+role(who)+'/documents/'+parent+'/attachments'+suffix+'?version=1',
          {method:body?'POST':'GET',headers:{Origin:origin,'Cf-Access-Jwt-Assertion':who,Cookie:sessionCookie+'='+token(who)},body}),env)
      const form=(id:string,content=sample,name='notula-uat.txt',mime='text/plain')=>{
        const f=new FormData()
        f.append('id',id);f.append('file',new File([content],name,{type:mime}))
        return f
      }

      const uploaded=await send('owner','',form(first))
      expect(uploaded.status).toBe(201)
      expect(written).toHaveLength(2)
      const manifest=async()=>{
        await db.exec('RESET ROLE')
        const rows=(await db.query(`SELECT state,bytes,sha256,quarantine_key AS "quarantineKey",sealed_key AS "sealedKey" FROM ayn_office.passive_archive_files`)).rows
        await db.exec('SET ROLE ayn_staging_iam_agenda')
        return rows
      }
      const reader=supabaseReader(project,secret)
      const clean=await reconcile(await manifest(),reader)
      expect(clean).toMatchObject({rows:1,ok:true,findings:[]})
      expect(clean.objects).toBeGreaterThanOrEqual(2)

      const sealedKey=written.find(key=>key.startsWith('gate-sealed/'))!
      const quarantineKey=written.find(key=>key.startsWith('gate-quarantine/'))!
      const put=await fetch('https://'+project+'.supabase.co/storage/v1/object/ayn-office-private/'+sealedKey,{
        method:'PUT',headers:{apikey:secret,'x-upsert':'true','Content-Type':'application/octet-stream'},
        body:new TextEncoder().encode('Tampered synthetic bytes.\n')})
      expect(put.ok).toBe(true)
      const altered=await reconcile(await manifest(),reader)
      expect(altered.ok).toBe(false)
      expect(altered.counts).toEqual({sealed_size_mismatch:1})

      const store=attachmentStore({...env,ATTACHMENT_PROVIDER:'supabase'} as unknown as WorkerBindings)!
      await store.delete(sealedKey)
      const missing=await reconcile(await manifest(),reader)
      expect(missing.counts).toEqual({sealed_missing:1})
      expect(quarantineKey).toBeTruthy()
      const report=JSON.stringify(missing)
      expect(report).not.toMatch(/gate-|[0-9a-f]{64}|sb_secret|supabase/i)
    } finally {
      const store=attachmentStore({...env,ATTACHMENT_PROVIDER:'supabase'} as unknown as WorkerBindings)!
      for(const key of new Set(written))await store.delete(key).catch(()=>undefined)
      await db.close()
    }
    const store=attachmentStore({...env,ATTACHMENT_PROVIDER:'supabase'} as unknown as WorkerBindings)!
    for(const key of new Set(written))expect(await store.get(key)).toBeNull()
  },120_000)
})
