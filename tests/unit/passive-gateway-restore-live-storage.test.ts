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
 * Opt-in live logical backup/restore rehearsal of the passive gateway (database rows + Storage objects) against the dedicated private Storage project.
 * The Worker, policy and PostgreSQL schema are the real code (PGlite); only the Storage is real Supabase.
 * Skipped unless AYN_LIVE_STORAGE=1. Synthetic bytes only; every object it writes is removed afterwards.
 * Refuses the staging project. Required: SUPABASE_PROJECT_REF, SUPABASE_STORAGE_SECRET_KEY (sb_secret_...).
 */
const stagingRef='nscbitmsewmixfcojaka'
const live=process.env.AYN_LIVE_STORAGE==='1'
const project=process.env.SUPABASE_PROJECT_REF??''
const secret=process.env.SUPABASE_STORAGE_SECRET_KEY??''
const origin='http://127.0.0.1:4010'
const first='ad500000-0000-4000-8000-000000000001'
const doc='ad500000-0000-4000-8000-000000000004'
const sample='Notula sintetis rapat AYN (uji Storage nyata).\nTindak lanjut diperlukan.\n'
const role=(who:string)=>'live-rest-mandate-'+who
const token=(who:string)=>(who==='owner'?'7':who==='pa'?'8':'9').repeat(64)
const mail=(who:string)=>who+'@example.invalid'

describe.skipIf(!live)('logical backup and restore of the passive archive on dedicated private Supabase Storage (live, synthetic)',()=>{
  it('refuses staging and missing configuration',()=>{
    expect(project).not.toBe(stagingRef)
    expect(project).toMatch(/^[a-z0-9]{20}$/)
    expect(secret).toMatch(/^sb_secret_/)
  })

  it('restores rows and objects into a fresh database and bucket state, and the gateway serves them again',async()=>{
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
    const now=Math.floor(Date.now()/1000)
    const dbs:PGlite[]=[]
    const store=attachmentStore({...env,ATTACHMENT_PROVIDER:'supabase'} as unknown as WorkerBindings)!
    async function build(){
      const db=new PGlite()
      dbs.push(db)
      for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
        '0009_staging_iam_agenda_role','0018_pora_report_metadata','0022_staging_request_scope','0032_secretariat_documents',
        '0033_archive_attachments','proposals/passive_archive_gateway']){
        await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
      }
      await db.exec("INSERT INTO ayn_office.workspaces VALUES ('live-rest-office','Private live fixture'),('other-rest-office','Other')")
      for(const who of ['owner','pa','outsider']){
        await db.query('INSERT INTO ayn_office.identities VALUES($1,$2,1)',[who,mail(who)])
        await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)',
          [await hashToken(token(who)),who,now+3600])
        await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
          VALUES($1,$2,$3,$4,$5,1,$6)`,[role(who),who,who==='outsider'?'other-rest-office':'live-rest-office',
          who==='pa'?'assistant':'owner',who==='pa'?role('owner'):null,now+3600])
      }
      await db.query(`INSERT INTO ayn_office.secretariat_document_versions
        (workspace_id,id,version,kind,category,confidentiality,title,content,status,actor_mandate_id)
        VALUES('live-rest-office',$1,1,'document','general','office','Synthetic office','Fixture text','draft',$2)`,
        [doc,role('owner')])
      await db.exec('SET ROLE ayn_staging_iam_agenda')
      const worker=createPostgresStaging(async assertion=>['owner','pa','outsider'].includes(assertion??'')
        ?{subject:assertion!,email:mail(assertion!),expiresAt:now+3600}:undefined,
        ()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}}),
        undefined,recording,'development',{passiveArchiveGateway:true})
      const send=(who:string,suffix='',body?:FormData)=>
        worker.fetch(new Request(origin+'/api/v1/secretariat/'+role(who)+'/documents/'+doc+'/attachments'+suffix+'?version=1',
          {method:body?'POST':'GET',headers:{Origin:origin,'Cf-Access-Jwt-Assertion':who,Cookie:sessionCookie+'='+token(who)},body}),env)
      const privileged=async<T,>(run:()=>Promise<T>)=>{
        await db.exec('RESET ROLE')
        try{return await run()}finally{await db.exec('SET ROLE ayn_staging_iam_agenda')}
      }
      return {db,send,privileged}
    }
    try {
      const source=await build()
      const body=new FormData()
      body.append('id',first);body.append('file',new File([sample],'notula-uat.txt',{type:'text/plain'}))
      expect((await source.send('owner','',body)).status).toBe(201)
      expect(written).toHaveLength(2)

      // Backup: logical export of the rows plus the exact object bytes. No provider backup is assumed.
      const backup=await source.privileged(async()=>({
        files:(await source.db.query<{rows:unknown}>('SELECT coalesce(jsonb_agg(to_jsonb(f)),\'[]\') AS rows FROM ayn_office.passive_archive_files f')).rows[0]!.rows,
        audit:(await source.db.query<{rows:unknown}>('SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id),\'[]\') AS rows FROM ayn_office.passive_archive_audit a')).rows[0]!.rows,
      }))
      const objects=new Map<string,Uint8Array>()
      for(const key of written){
        const object=await store.get(key)
        expect(object).not.toBeNull()
        objects.set(key,new Uint8Array(await object!.arrayBuffer()))
      }
      expect(objects.size).toBe(2)

      // Disaster: the database is gone and the objects are removed from Storage.
      for(const key of written)await store.delete(key)
      const target=await build()
      const manifest=async()=>target.privileged(async()=>(await target.db.query(`SELECT state,bytes,sha256,quarantine_key AS "quarantineKey",sealed_key AS "sealedKey" FROM ayn_office.passive_archive_files`)).rows)
      expect(await manifest()).toEqual([])
      expect((await target.send('owner','/'+first+'/download')).status).toBe(404)

      // Restore: rows first, then objects under their original keys (no overwrite; they were removed).
      await target.privileged(async()=>{
        await target.db.query('INSERT INTO ayn_office.passive_archive_files SELECT * FROM jsonb_populate_recordset(null::ayn_office.passive_archive_files,$1::jsonb)',[JSON.stringify(backup.files)])
        await target.db.query('INSERT INTO ayn_office.passive_archive_audit SELECT * FROM jsonb_populate_recordset(null::ayn_office.passive_archive_audit,$1::jsonb)',[JSON.stringify(backup.audit)])
      })
      const missing=await reconcile(await manifest(),supabaseReader(project,secret))
      expect(missing.counts).toEqual({quarantine_missing:1,sealed_missing:1})
      for(const [key,bytes] of objects)await store.put(key,bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer)
      const restored=await reconcile(await manifest(),supabaseReader(project,secret))
      expect(restored).toMatchObject({rows:1,ok:true,findings:[]})

      const download=await target.send('owner','/'+first+'/download')
      expect(download.status).toBe(200)
      expect(await download.text()).toBe(sample)
      expect((await target.send('pa','/'+first+'/preview')).status).toBe(200)
      const actions=await target.privileged(async()=>(await target.db.query<{action:string}>('SELECT DISTINCT action FROM ayn_office.passive_archive_audit')).rows.map(r=>r.action))
      for(const action of ['quarantined','sealed','download','preview'])expect(actions).toContain(action)
    } finally {
      for(const key of new Set(written))await store.delete(key).catch(()=>undefined)
      for(const db of dbs)await db.close().catch(()=>undefined)
    }
    for(const key of new Set(written))expect(await store.get(key)).toBeNull()
  },180_000)
})
