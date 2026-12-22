import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {describe,expect,it} from 'vitest'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import {attachmentStore} from '../../apps/api/src/attachment-store'
import type {WorkerBindings} from '../../apps/api/src/env'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'

/**
 * Opt-in live check of legal hold and non-destructive reseal against the dedicated private Storage project.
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
const doc='ad400000-0000-4000-8000-000000000004'
const sample='Notula sintetis rapat AYN (uji Storage nyata).\nTindak lanjut diperlukan.\n'
const role=(who:string)=>'live-hr-mandate-'+who
const token=(who:string)=>(who==='owner'?'d':who==='pa'?'e':'f').repeat(64)
const mail=(who:string)=>who+'@example.invalid'

describe.skipIf(!live)('legal hold and reseal on dedicated private Supabase Storage (live, synthetic)',()=>{
  it('refuses staging and missing configuration',()=>{
    expect(project).not.toBe(stagingRef)
    expect(project).toMatch(/^[a-z0-9]{20}$/)
    expect(secret).toMatch(/^sb_secret_/)
  })

  it('holds, detects tampering, reseals from quarantine under a new key, and keeps the tampered object',async()=>{
    const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64),
      AYN_HYPERDRIVE:{connectionString:'isolated-fixture'},ATTACHMENT_PROVIDER:'supabase',
      SUPABASE_PROJECT_REF:project,SUPABASE_STORAGE_SECRET_KEY:secret}
    const written:string[]=[],methods:string[]=[]
    const recording:typeof fetch=async(input,init)=>{
      const req=new Request(input,init)
      methods.push(req.method)
      if(req.method==='POST'){
        const key=new URL(req.url).pathname.split('/ayn-office-private/')[1]
        if(key)written.push(key)
      }
      return fetch(req)
    }
    const db=new PGlite()
    const now=Math.floor(Date.now()/1000)
    const store=attachmentStore({...env} as unknown as WorkerBindings)!
    try {
      for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
        '0009_staging_iam_agenda_role','0018_pora_report_metadata','0022_staging_request_scope','0032_secretariat_documents',
        '0033_archive_attachments','proposals/passive_archive_gateway','proposals/passive_archive_hold_reseal']){
        await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
      }
      await db.exec("INSERT INTO ayn_office.workspaces VALUES ('live-office','Private live fixture'),('other-office','Other')")
      for(const who of ['owner','pa']){
        await db.query('INSERT INTO ayn_office.identities VALUES($1,$2,1)',[who,mail(who)])
        await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)',
          [await hashToken(token(who)),who,now+3600])
        await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
          VALUES($1,$2,'live-office',$3,$4,1,$5)`,[role(who),who,who==='pa'?'assistant':'owner',who==='pa'?role('owner'):null,now+3600])
      }
      await db.query(`INSERT INTO ayn_office.secretariat_document_versions
        (workspace_id,id,version,kind,category,confidentiality,title,content,status,actor_mandate_id)
        VALUES('live-office',$1,1,'document','general','office','Synthetic office','Fixture text','draft',$2)`,[doc,role('owner')])
      await db.exec('SET ROLE ayn_staging_iam_agenda')
      const worker=createPostgresStaging(async assertion=>['owner','pa'].includes(assertion??'')
        ?{subject:assertion!,email:mail(assertion!),expiresAt:now+3600}:undefined,
        ()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}}),
        undefined,recording,'development',{passiveArchiveGateway:true})
      const call=(who:string,suffix='',init:{body?:BodyInit;json?:unknown}={})=>
        worker.fetch(new Request(origin+'/api/v1/secretariat/'+role(who)+'/documents/'+doc+'/attachments'+suffix+'?version=1',{
          method:init.body||init.json!==undefined?'POST':'GET',
          headers:{Origin:origin,'Cf-Access-Jwt-Assertion':who,Cookie:sessionCookie+'='+token(who),
            ...(init.json!==undefined?{'Content-Type':'application/json'}:{})},
          body:init.json!==undefined?JSON.stringify(init.json):init.body}),env)
      const f=new FormData();f.append('id',first);f.append('file',new File([sample],'notula-uat.txt',{type:'text/plain'}))
      expect((await call('owner','',{body:f})).status).toBe(201)
      const sealedKey=written.find(key=>key.startsWith('gate-sealed/'))!

      expect((await call('pa','/'+first+'/hold',{json:{hold:true}})).status).toBe(404)
      expect(await (await call('owner','/'+first+'/hold',{json:{hold:true}})).json()).toEqual({legalHold:true})
      expect(await (await call('owner','/'+first+'/hold',{json:{hold:false}})).json()).toEqual({legalHold:false})
      expect(await (await call('owner','/'+first+'/reseal',{body:'{}'})).json()).toEqual({status:'not_needed'})

      const tampered=await fetch('https://'+project+'.supabase.co/storage/v1/object/ayn-office-private/'+sealedKey,{
        method:'PUT',headers:{apikey:secret,'x-upsert':'true','Content-Type':'application/octet-stream'},
        body:new TextEncoder().encode('Tampered synthetic bytes.\n')})
      expect(tampered.ok).toBe(true)
      expect((await call('owner','/'+first+'/download')).status).toBe(503)
      expect((await call('pa','/'+first+'/reseal',{body:'{}'})).status).toBe(404)
      const resealed=await call('owner','/'+first+'/reseal',{body:'{}'})
      expect(resealed.status).toBe(200)
      expect(await resealed.json()).toEqual({status:'resealed'})
      const newKey=written.at(-1)!
      expect(newKey).not.toBe(sealedKey)
      const download=await call('pa','/'+first+'/download')
      expect(download.status).toBe(200)
      expect(await download.text()).toBe(sample)
      expect(methods).not.toContain('DELETE')
      const kept=await store.get(sealedKey)
      expect(new TextDecoder().decode(await kept!.arrayBuffer())).toBe('Tampered synthetic bytes.\n')

      await db.exec('RESET ROLE')
      const actions=(await db.query<{action:string}>('SELECT DISTINCT action FROM ayn_office.passive_archive_audit')).rows.map(r=>r.action)
      for(const action of ['hold','release','resealed','integrity_failed','sealed'])expect(actions).toContain(action)
    } finally {
      for(const key of new Set(written))await store.delete(key).catch(()=>undefined)
      await db.close()
    }
    for(const key of new Set(written))expect(await store.get(key)).toBeNull()
  },120_000)
})
