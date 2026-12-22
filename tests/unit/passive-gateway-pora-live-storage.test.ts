import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {describe,expect,it} from 'vitest'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import {attachmentStore} from '../../apps/api/src/attachment-store'
import type {WorkerBindings} from '../../apps/api/src/env'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {passiveArchivePage} from '../../packages/contracts/src/passive-archive-gateway'

/**
 * Opt-in live check of the passive gateway's PORA report path against the dedicated private Storage project.
 * Worker, policy and PostgreSQL schema are real code (PGlite); only Storage is real Supabase.
 * Skipped unless AYN_LIVE_STORAGE=1. Synthetic bytes only; every object written is removed afterwards.
 * Refuses the staging project. Required: SUPABASE_PROJECT_REF, SUPABASE_STORAGE_SECRET_KEY (sb_secret_...).
 */
const stagingRef='nscbitmsewmixfcojaka'
const live=process.env.AYN_LIVE_STORAGE==='1'
const project=process.env.SUPABASE_PROJECT_REF??''
const secret=process.env.SUPABASE_STORAGE_SECRET_KEY??''
const origin='http://127.0.0.1:4010'
const event='ad300000-0000-4000-8000-000000000006'
const sealed='ad300000-0000-4000-8000-000000000001',blocked='ad300000-0000-4000-8000-000000000002'
const sample='Laporan sintetis PORA (uji Storage nyata).\nEvaluasi diperlukan.\n'
const role=(who:string)=>'live-pora-mandate-'+who
const token=(who:string)=>(who==='owner'?'1':who==='pa'?'2':'3').repeat(64)
const mail=(who:string)=>who+'@example.invalid'

describe.skipIf(!live)('passive gateway PORA report path on dedicated private Supabase Storage (live, synthetic)',()=>{
  it('refuses staging and missing configuration',()=>{
    expect(project).not.toBe(stagingRef)
    expect(project).toMatch(/^[a-z0-9]{20}$/)
    expect(secret).toMatch(/^sb_secret_/)
  })

  it('seals, previews, blocks, scopes and detects tampering for a report with real objects',async()=>{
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
      await db.exec("INSERT INTO ayn_office.workspaces VALUES ('live-pora-office','Private live fixture'),('other-pora-office','Other')")
      for(const who of ['owner','pa','outsider']){
        await db.query('INSERT INTO ayn_office.identities VALUES($1,$2,1)',[who,mail(who)])
        await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)',
          [await hashToken(token(who)),who,now+3600])
        await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
          VALUES($1,$2,$3,$4,$5,1,$6)`,[role(who),who,who==='outsider'?'other-pora-office':'live-pora-office',
          who==='pa'?'assistant':'owner',who==='pa'?role('owner'):null,now+3600])
      }
      await db.query(`INSERT INTO ayn_office.pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
        VALUES('live-pora-office','program','Synthetic program','',$1,$1,1,1)`,[role('owner')])
      await db.query(`INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,status,
        created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
        VALUES('live-pora-office',$1,'program','Synthetic event','','',1,2,'completed',$2,$2,1,1)`,[event,role('owner')])
      await db.query(`INSERT INTO ayn_office.pora_event_reports(workspace_id,event_id,results,evaluation,follow_up,author_mandate_id,updated_by,updated_at)
        VALUES('live-pora-office',$1,'Synthetic report','','',$2,$2,1)`,[event,role('pa')])
      await db.exec('SET ROLE ayn_staging_iam_agenda')
      const worker=createPostgresStaging(async assertion=>['owner','pa','outsider'].includes(assertion??'')
        ?{subject:assertion!,email:mail(assertion!),expiresAt:now+3600}:undefined,
        ()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}}),
        undefined,recording,'development',{passiveArchiveGateway:true})
      const send=(who:string,suffix='',body?:FormData)=>
        worker.fetch(new Request(origin+'/api/v1/pora/'+role(who)+'/events/'+event+'/report/attachments'+suffix+'?version=1',
          {method:body?'POST':'GET',headers:{Origin:origin,'Cf-Access-Jwt-Assertion':who,Cookie:sessionCookie+'='+token(who)},body}),env)
      const form=(id:string,content=sample,name='laporan-uat.txt',mime='text/plain')=>{
        const f=new FormData()
        f.append('id',id);f.append('file',new File([content],name,{type:mime}))
        return f
      }

      // Scope: an outsider sees nothing, and the owner cannot write to an assistant-authored report.
      expect((await send('outsider')).status).toBe(404)
      expect((await send('owner','',form(sealed))).status).toBe(404)
      expect(written).toEqual([])

      const uploaded=await send('pa','',form(sealed))
      expect(uploaded.status).toBe(201)
      expect(await uploaded.json()).toEqual({status:'sealed',reason:null})
      expect(written.map(key=>key.split('/')[0])).toEqual(['gate-quarantine','gate-sealed'])
      expect((await send('pa','',form(sealed))).status).toBe(200)
      expect((await send('pa','',form(sealed,'Text replacement'))).status).toBe(409)
      expect(written).toHaveLength(2)

      const preview=await send('owner','/'+sealed+'/preview')
      expect(preview.status).toBe(200)
      expect(preview.headers.get('Content-Security-Policy')).toMatch(/sandbox.*default-src 'none'/)
      const html=await preview.text()
      expect(html).toContain('<pre>'+sample+'</pre>')
      expect(html).not.toMatch(/gate-|<script|<iframe/i)
      const download=await send('pa','/'+sealed+'/download')
      expect(download.status).toBe(200)
      expect(await download.text()).toBe(sample)
      expect((await send('outsider','/'+sealed+'/download')).status).toBe(404)

      const bad=await send('pa','',form(blocked,'Inert fixture body','unsupported.pdf','application/pdf'))
      expect(bad.status).toBe(422)
      expect((await send('owner','/'+blocked+'/preview')).status).toBe(404)

      // Tamper with the sealed object directly in Storage: the gateway must refuse to serve it.
      const sealedKey=written.find(key=>key.startsWith('gate-sealed/'))!
      const tampered=await fetch('https://'+project+'.supabase.co/storage/v1/object/ayn-office-private/'+sealedKey,{
        method:'PUT',headers:{apikey:secret,'x-upsert':'true','Content-Type':'application/octet-stream'},
        body:new TextEncoder().encode('Tampered synthetic bytes.\n')})
      expect(tampered.ok).toBe(true)
      expect((await send('owner','/'+sealed+'/download')).status).toBe(503)
      expect((await send('owner','/'+sealed+'/preview')).status).toBe(404)
      expect(passiveArchivePage.parse(await (await send('owner')).json()).entries
        .find(entry=>entry.id===sealed)).toMatchObject({status:'failed',reason:'integrity'})

      await db.exec('RESET ROLE')
      const actions=(await db.query<{action:string}>('SELECT DISTINCT action FROM ayn_office.passive_archive_audit')).rows.map(r=>r.action)
      for(const action of ['quarantined','sealed','preview','download','blocked','integrity_failed'])expect(actions).toContain(action)
      const kinds=(await db.query<{kind:string}>('SELECT DISTINCT kind FROM ayn_office.passive_archive_files')).rows.map(r=>r.kind)
      expect(kinds).toEqual(['report'])
    } finally {
      const store=attachmentStore({...env,ATTACHMENT_PROVIDER:'supabase'} as unknown as WorkerBindings)!
      for(const key of new Set(written))await store.delete(key).catch(()=>undefined)
      await db.close()
    }
    const store=attachmentStore({...env,ATTACHMENT_PROVIDER:'supabase'} as unknown as WorkerBindings)!
    for(const key of new Set(written))expect(await store.get(key)).toBeNull()
  },120_000)
})
