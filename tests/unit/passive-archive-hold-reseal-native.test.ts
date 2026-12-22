import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {passiveArchivePage} from '../../packages/contracts/src/passive-archive-gateway'

const origin='http://127.0.0.1:4010'
const project='abcdefghijklmnopqrst'
const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64),
  AYN_HYPERDRIVE:{connectionString:'isolated-fixture'},ATTACHMENT_PROVIDER:'supabase',
  SUPABASE_PROJECT_REF:project,SUPABASE_STORAGE_SECRET_KEY:'sb_secret_fixture_only'}
const first='ad300000-0000-4000-8000-000000000001',second='ad300000-0000-4000-8000-000000000002'
const doc='ad300000-0000-4000-8000-000000000004'
const sample='Notula sintetis rapat AYN.\nTindak lanjut diperlukan.\n'
const role=(who:string)=>'fixture-mandate-'+who
const token=(who:string)=>(who==='owner'?'a':who==='pa'?'b':'c').repeat(64)
const mail=(who:string)=>who+'@example.invalid'

it('records an owner-only legal hold and reseals a tampered copy from verified quarantine without overwriting or deleting',async()=>{
  const db=new PGlite()
  const now=Math.floor(Date.now()/1000)
  const objects=new Map<string,Uint8Array>(),writes:string[]=[],methods:string[]=[]
  const mock:typeof fetch=async(input,init)=>{
    const req=new Request(input,init), url=new URL(req.url)
    methods.push(req.method)
    const key=url.pathname.split('/ayn-office-private/')[1]!
    if(req.method==='POST'){
      expect(req.headers.get('x-upsert')).toBe('false')
      expect(objects.has(key)).toBe(false)
      writes.push(key)
      objects.set(key,new Uint8Array(await req.arrayBuffer()))
      return new Response(null,{status:201})
    }
    const bytes=objects.get(key)
    return bytes?new Response(Uint8Array.from(bytes),{status:200}):new Response(null,{status:404})
  }
  try {
    for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
      '0009_staging_iam_agenda_role','0018_pora_report_metadata','0022_staging_request_scope','0032_secretariat_documents',
      '0033_archive_attachments','proposals/passive_archive_gateway','proposals/passive_archive_hold_reseal']){
      await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
    }
    await db.exec("INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Private fixture'),('other-office','Other')")
    for(const who of ['owner','pa','outsider']){
      await db.query('INSERT INTO ayn_office.identities VALUES($1,$2,1)',[who,mail(who)])
      await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)',
        [await hashToken(token(who)),who,now+3600])
      await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
        VALUES($1,$2,$3,$4,$5,1,$6)`,[role(who),who,who==='outsider'?'other-office':'fixture-office',
        who==='pa'?'assistant':'owner',who==='pa'?role('owner'):null,now+3600])
    }
    await db.query(`INSERT INTO ayn_office.secretariat_document_versions
      (workspace_id,id,version,kind,category,confidentiality,title,content,status,actor_mandate_id)
      VALUES('fixture-office',$1,1,'document','general','office','Synthetic office','Fixture text','draft',$2)`,[doc,role('owner')])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const worker=createPostgresStaging(async assertion=>['owner','pa','outsider'].includes(assertion??'')
      ?{subject:assertion!,email:mail(assertion!),expiresAt:now+3600}:undefined,
      ()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}}),
      undefined,mock,'development',{passiveArchiveGateway:true})
    const call=(who:string,suffix='',init:{method?:string;body?:BodyInit;json?:unknown;host?:string}={})=>
      worker.fetch(new Request(origin+'/api/v1/secretariat/'+role(who)+'/documents/'+doc+'/attachments'+suffix+'?version=1',{
        method:init.method??(init.body||init.json!==undefined?'POST':'GET'),
        headers:{Origin:init.host??origin,'Cf-Access-Jwt-Assertion':who,Cookie:sessionCookie+'='+token(who),
          ...(init.json!==undefined?{'Content-Type':'application/json'}:{})},
        body:init.json!==undefined?JSON.stringify(init.json):init.body}),env)
    const form=(id:string)=>{const f=new FormData();f.append('id',id);f.append('file',new File([sample],'notula.txt',{type:'text/plain'}));return f}
    const list=async(who:string)=>passiveArchivePage.parse(await (await call(who)).json())

    expect((await call('owner','',{body:form(first)})).status).toBe(201)
    const [quarantineKey,sealedKey]=writes as [string,string]
    expect(writes.map(k=>k.split('/')[0])).toEqual(['gate-quarantine','gate-sealed'])

    // Legal hold: owner only, idempotent, visible to owners only, audited once per change.
    for(const who of ['pa','outsider'])
      expect((await call(who,'/'+first+'/hold',{json:{hold:true}})).status).toBe(404)
    expect((await call('owner','/'+first+'/hold',{json:{hold:'yes'}})).status).toBe(400)
    expect((await call('owner','/'+first+'/hold',{json:{hold:true},host:'https://outside.example.invalid'})).status).toBe(403)
    expect((await list('owner')).entries[0]!.legalHold).toBe(false)
    const held=await call('owner','/'+first+'/hold',{json:{hold:true}})
    expect(held.status).toBe(200)
    expect(await held.json()).toEqual({legalHold:true})
    expect((await call('owner','/'+first+'/hold',{json:{hold:true}})).status).toBe(200)
    expect((await list('owner')).entries[0]!.legalHold).toBe(true)
    expect((await list('pa')).entries[0]).not.toHaveProperty('legalHold')
    expect(await (await call('owner','/'+first+'/hold',{json:{hold:false}})).json()).toEqual({legalHold:false})
    expect((await list('owner')).entries[0]!.legalHold).toBe(false)

    // A healthy copy needs no recovery and nothing is written.
    const before=writes.length
    const healthy=await call('owner','/'+first+'/reseal',{method:'POST',body:'{}'})
    expect(healthy.status).toBe(200)
    expect(await healthy.json()).toEqual({status:'not_needed'})
    expect(writes).toHaveLength(before)

    // Tamper with the sealed object: reads fail closed, only the owner can reseal, and the old object is kept.
    const tampered=Uint8Array.from(objects.get(sealedKey)!);tampered[0]=65;objects.set(sealedKey,tampered)
    expect((await call('owner','/'+first+'/download')).status).toBe(503)
    expect((await list('owner')).entries[0]).toMatchObject({status:'failed',reason:'integrity'})
    const beforeDenied=writes.length
    for(const who of ['pa','outsider'])expect((await call(who,'/'+first+'/reseal',{method:'POST',body:'{}'})).status).toBe(404)
    expect(writes).toHaveLength(beforeDenied) // denied callers cause no Storage writes
    expect((await call('owner','/'+first+'/reseal',{method:'POST',body:'{}',host:'https://outside.example.invalid'})).status).toBe(403)
    const resealed=await call('owner','/'+first+'/reseal',{method:'POST',body:'{}'})
    expect(resealed.status).toBe(200)
    expect(await resealed.json()).toEqual({status:'resealed'})
    const newKey=writes.at(-1)!
    expect(newKey).toMatch(/^gate-sealed\//)
    expect(newKey).not.toBe(sealedKey)
    expect(objects.get(sealedKey)![0]).toBe(65) // the tampered object is retained as evidence
    expect((await list('owner')).entries[0]).toMatchObject({status:'sealed',reason:null})
    const download=await call('pa','/'+first+'/download')
    expect(download.status).toBe(200)
    expect(await download.text()).toBe(sample)
    expect((await call('pa','/'+first+'/preview')).status).toBe(200)
    expect(methods).not.toContain('DELETE')
    expect(methods).not.toContain('PUT')

    // If the quarantine copy is also damaged, nothing is published and the entry stays failed.
    expect((await call('owner','',{body:form(second)})).status).toBe(201)
    const [q2,s2]=writes.slice(-2) as [string,string]
    const bad=Uint8Array.from(objects.get(s2)!);bad[0]=66;objects.set(s2,bad)
    const badQ=Uint8Array.from(objects.get(q2)!);badQ[0]=66;objects.set(q2,badQ)
    expect((await call('owner','/'+second+'/download')).status).toBe(503)
    const count=writes.length
    const lost=await call('owner','/'+second+'/reseal',{method:'POST',body:'{}'})
    expect(lost.status).toBe(409)
    expect(await lost.json()).toEqual({error:{code:'unrecoverable'}})
    expect(writes).toHaveLength(count)
    expect((await list('owner')).entries.find(e=>e.id===second)).toMatchObject({status:'failed',reason:'integrity'})
    expect(quarantineKey).not.toBe(q2)

    await db.exec('RESET ROLE')
    const audit=(await db.query<{action:string;n:number}>(
      'SELECT action,count(*)::int n FROM ayn_office.passive_archive_audit GROUP BY action ORDER BY action')).rows
    expect(Object.fromEntries(audit.map(r=>[r.action,r.n]))).toMatchObject({hold:1,release:1,resealed:1})
  }finally{await db.close()}
},70_000)
