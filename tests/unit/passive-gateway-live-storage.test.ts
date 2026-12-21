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
 * Opt-in live check of the passive Secure File Gateway against the dedicated private Storage project.
 * The Worker, policy and PostgreSQL schema are the real code (PGlite); only the Storage is real Supabase.
 * Skipped unless AYN_LIVE_STORAGE=1. Synthetic bytes only; every object it writes is removed afterwards.
 * Refuses the staging project. Required: SUPABASE_PROJECT_REF, SUPABASE_STORAGE_SECRET_KEY (sb_secret_...).
 */
const stagingRef='nscbitmsewmixfcojaka'
const live=process.env.AYN_LIVE_STORAGE==='1'
const project=process.env.SUPABASE_PROJECT_REF??''
const secret=process.env.SUPABASE_STORAGE_SECRET_KEY??''
const origin='http://127.0.0.1:4010'
const first='ad200000-0000-4000-8000-000000000001',blocked='ad200000-0000-4000-8000-000000000002'
const doc='ad200000-0000-4000-8000-000000000004',confidential='ad200000-0000-4000-8000-000000000005'
const sample='Notula sintetis rapat AYN (uji Storage nyata).\nTindak lanjut diperlukan.\n'
const role=(who:string)=>'live-mandate-'+who
const token=(who:string)=>(who==='owner'?'d':who==='pa'?'e':'f').repeat(64)
const mail=(who:string)=>who+'@example.invalid'

describe.skipIf(!live)('passive gateway on dedicated private Supabase Storage (live, synthetic)',()=>{
  it('refuses staging and missing configuration',()=>{
    expect(project).not.toBe(stagingRef)
    expect(project).toMatch(/^[a-z0-9]{20}$/)
    expect(secret).toMatch(/^sb_secret_/)
  })

  it('quarantines, seals, previews, downloads, blocks and detects tampering with real objects',async()=>{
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
      await db.exec("INSERT INTO ayn_office.workspaces VALUES ('live-office','Private live fixture'),('other-office','Other')")
      for(const who of ['owner','pa','outsider']){
        await db.query('INSERT INTO ayn_office.identities VALUES($1,$2,1)',[who,mail(who)])
        await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)',
          [await hashToken(token(who)),who,now+3600])
        await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
          VALUES($1,$2,$3,$4,$5,1,$6)`,[role(who),who,who==='outsider'?'other-office':'live-office',
          who==='pa'?'assistant':'owner',who==='pa'?role('owner'):null,now+3600])
      }
      await db.query(`INSERT INTO ayn_office.secretariat_document_versions
        (workspace_id,id,version,kind,category,confidentiality,title,content,status,actor_mandate_id)
        VALUES('live-office',$1,1,'document','general','office','Synthetic office','Fixture text','draft',$3),
        ('live-office',$2,1,'document','general','confidential','Synthetic confidential','Fixture text','draft',$3)`,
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

      expect((await send('outsider')).status).toBe(404)
      expect((await send('pa','',undefined,confidential)).status).toBe(404)
      expect(written).toEqual([])

      const uploaded=await send('owner','',form(first))
      expect(uploaded.status).toBe(201)
      expect(await uploaded.json()).toEqual({status:'sealed',reason:null})
      expect(written.map(key=>key.split('/')[0])).toEqual(['gate-quarantine','gate-sealed'])
      expect((await send('owner','',form(first))).status).toBe(200)
      expect((await send('owner','',form(first,'Text replacement'))).status).toBe(409)
      expect(written).toHaveLength(2)

      const preview=await send('pa','/'+first+'/preview')
      expect(preview.status).toBe(200)
      expect(preview.headers.get('Content-Security-Policy')).toMatch(/sandbox.*default-src 'none'/)
      expect(preview.headers.get('Cache-Control')).toBe('no-store')
      const html=await preview.text()
      expect(html).toContain('<pre>'+sample+'</pre>')
      expect(html).not.toMatch(/gate-|<script|<iframe/i)
      const download=await send('owner','/'+first+'/download')
      expect(download.status).toBe(200)
      expect(download.headers.get('Content-Disposition')).toContain('attachment')
      expect(download.headers.get('X-Content-Type-Options')).toBe('nosniff')
      expect(await download.text()).toBe(sample)
      expect((await send('outsider','/'+first+'/download')).status).toBe(404)

      const bad=await send('owner','',form(blocked,'Inert fixture body','unsupported.pdf','application/pdf'))
      expect(bad.status).toBe(422)
      expect((await bad.json()).status).toBe('blocked')
      expect((await send('owner','/'+blocked+'/download')).status).toBe(404)
      expect((await send('pa','/'+blocked+'/preview')).status).toBe(404)

      // Tamper with the sealed object directly in Storage: the gateway must refuse to serve it.
      const sealedKey=written.find(key=>key.startsWith('gate-sealed/'))!
      const tampered=await fetch('https://'+project+'.supabase.co/storage/v1/object/ayn-office-private/'+sealedKey,{
        method:'PUT',headers:{apikey:secret,'x-upsert':'true','Content-Type':'application/octet-stream'},
        body:new TextEncoder().encode('Tampered synthetic bytes.\n')})
      expect(tampered.ok).toBe(true)
      expect((await send('owner','/'+first+'/download')).status).toBe(503)
      expect((await send('owner','/'+first+'/preview')).status).toBe(404)
      expect(passiveArchivePage.parse(await (await send('owner')).json()).entries
        .find(entry=>entry.id===first)).toMatchObject({status:'failed',reason:'integrity'})

      await db.exec('RESET ROLE')
      const actions=(await db.query<{action:string}>('SELECT DISTINCT action FROM ayn_office.passive_archive_audit')).rows.map(r=>r.action)
      for(const action of ['quarantined','sealed','preview','download','blocked','integrity_failed'])expect(actions).toContain(action)
    } finally {
      const store=attachmentStore({...env,ATTACHMENT_PROVIDER:'supabase'} as unknown as WorkerBindings)!
      for(const key of new Set(written))await store.delete(key).catch(()=>undefined)
      await db.close()
    }
    const store=attachmentStore({...env,ATTACHMENT_PROVIDER:'supabase'} as unknown as WorkerBindings)!
    for(const key of new Set(written))expect(await store.get(key)).toBeNull()
  },120_000)
})
