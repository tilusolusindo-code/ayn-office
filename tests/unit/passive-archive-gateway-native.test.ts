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
const first='ad100000-0000-4000-8000-000000000001',blocked='ad100000-0000-4000-8000-000000000002'
const unavailable='ad100000-0000-4000-8000-000000000003'
const doc='ad100000-0000-4000-8000-000000000004'
const confidential='ad100000-0000-4000-8000-000000000005'
const event='ad100000-0000-4000-8000-000000000006'
const reportAttachment='ad100000-0000-4000-8000-000000000007'
const sample='Notula sintetis rapat AYN.\nTindak lanjut diperlukan.\n'
const role=(who:string)=>'fixture-mandate-'+who
const token=(who:string)=>(who==='owner'?'a':who==='pa'?'b':'c').repeat(64)
const mail=(who:string)=>who+'@example.invalid'
function signal(){
  let resolve:()=>void=()=>{}
  const promise=new Promise<void>(done=>{resolve=done})
  return {promise,resolve}
}

it('holds quarantine before access and streams only an authorized audited immutable passive copy through native Worker HTTP',async()=>{
  const db=new PGlite()
  const now=Math.floor(Date.now()/1000)
  const writes:string[]=[],reads:string[]=[]
  const objects=new Map<string,Uint8Array>()
  const quarantineEntered=signal(), releaseQuarantine=signal()
  let holdFirst=true,failSeal=false,revokeDuringRead=false
  let markedRevoked=false
  const mock:typeof fetch=async(input,init)=>{
    const req=new Request(input,init), url=new URL(req.url)
    expect(url.origin).toBe('https://'+project+'.supabase.co')
    expect(req.headers.get('apikey')).toBe(env.SUPABASE_STORAGE_SECRET_KEY)
    expect(req.redirect).toBe('manual')
    const key=url.pathname.split('/ayn-office-private/')[1]!
    expect(key).toMatch(/^gate-(quarantine|sealed)\/[a-f0-9-]{36}$/)
    if(req.method==='POST'){
      expect(req.headers.get('x-upsert')).toBe('false')
      expect(objects.has(key)).toBe(false)
      writes.push(key)
      if(failSeal&&key.startsWith('gate-sealed/'))return new Response(null,{status:503})
      objects.set(key,new Uint8Array(await req.arrayBuffer()))
      if(holdFirst&&key.startsWith('gate-quarantine/')){
        holdFirst=false;quarantineEntered.resolve();await releaseQuarantine.promise
      }
      return new Response(null,{status:201})
    }
    expect(req.method).toBe('GET')
    expect(url.pathname).toContain('/object/authenticated/')
    reads.push(key)
    const bytes=objects.get(key)
    if(revokeDuringRead&&key.startsWith('gate-sealed/')){
      revokeDuringRead=false
      await db.exec('RESET ROLE')
      await db.query('UPDATE ayn_office.sessions SET revoked_at=$1 WHERE id_hash=$2',[now,await hashToken(token('pa'))])
      await db.exec('SET ROLE ayn_staging_iam_agenda')
      markedRevoked=true
    }
    return bytes?new Response(Uint8Array.from(bytes),{status:200}):new Response(null,{status:404})
  }
  try {
    for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
      '0009_staging_iam_agenda_role','0018_pora_report_metadata','0022_staging_request_scope','0032_secretariat_documents',
      '0033_archive_attachments','proposals/passive_archive_gateway']){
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
      VALUES('fixture-office',$1,1,'document','general','office','Synthetic office','Fixture text','draft',$3),
      ('fixture-office',$2,1,'document','general','confidential','Synthetic confidential','Fixture text','draft',$3)`,
      [doc,confidential,role('owner')])
    await db.query(`INSERT INTO ayn_office.pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      VALUES('fixture-office','program','Synthetic program','',$1,$1,1,1)`,[role('owner')])
    await db.query(`INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,status,
      created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      VALUES('fixture-office',$1,'program','Synthetic event','','',1,2,'completed',$2,$2,1,1)`,[event,role('owner')])
    await db.query(`INSERT INTO ayn_office.pora_event_reports(workspace_id,event_id,results,evaluation,follow_up,author_mandate_id,updated_by,updated_at)
      VALUES('fixture-office',$1,'Synthetic report','','',$2,$2,1)`,[event,role('pa')])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    await expect(db.query('SELECT * FROM ayn_office.passive_archive_files')).rejects.toMatchObject({code:'42501'})
    const worker=createPostgresStaging(async assertion=>['owner','pa','outsider'].includes(assertion??'')
      ?{subject:assertion!,email:mail(assertion!),expiresAt:now+3600}:undefined,
      ()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}}),
      undefined,mock,'development',{passiveArchiveGateway:true})
    const send=(who:string,suffix='',body?:FormData,parent=doc,version=1,host=origin)=>
      worker.fetch(new Request(host+'/api/v1/secretariat/'+role(who)+'/documents/'+parent+'/attachments'+suffix+'?version='+version,
        {method:body?'POST':'GET',headers:{Origin:origin,'Cf-Access-Jwt-Assertion':who,Cookie:sessionCookie+'='+token(who)},body}),env)
    const form=(id:string,content=sample,name='notula-uat.txt',mime='text/plain')=>{
      const f=new FormData()
      f.append('id',id);f.append('file',new File([content],name,{type:mime}))
      return f
    }

    expect((await send('outsider')).status).toBe(404)
    expect((await send('pa','',undefined,confidential)).status).toBe(404)
    expect((await send('owner','',undefined,doc,1,'https://outside.example.invalid')).status).toBe(404)
    expect(writes).toEqual([])
    const uploading=send('owner','',form(first))
    await Promise.race([quarantineEntered.promise,new Promise<never>((_,reject)=>setTimeout(()=>reject(new Error('Quarantine was not entered')),8_000))])
    try{
      const during=passiveArchivePage.parse(await (await send('owner')).json())
      expect(during.entries[0]).toMatchObject({id:first,status:'quarantined'})
      expect((await send('owner','/'+first+'/preview')).status).toBe(404)
      expect((await send('owner','/'+first+'/download')).status).toBe(404)
      expect(reads).toEqual([])
    }finally{releaseQuarantine.resolve()}
    const uploaded=await uploading
    expect(uploaded.status).toBe(201)
    expect(await uploaded.json()).toEqual({status:'sealed',reason:null})
    expect(writes.map(key=>key.split('/')[0])).toEqual(['gate-quarantine','gate-sealed'])
    expect((await send('owner','',form(first))).status).toBe(200)
    expect((await send('owner','',form(first,'Text replacement'))).status).toBe(409)
    expect(writes).toHaveLength(2)
    const safeKey=writes[1]!

    const preview=await send('pa','/'+first+'/preview')
    expect(preview.status).toBe(200)
    expect(preview.headers.get('Content-Security-Policy')).toMatch(/sandbox.*default-src 'none'/)
    expect(preview.headers.get('Content-Type')).toContain('text/html')
    expect(preview.headers.get('Cache-Control')).toBe('no-store')
    const html=await preview.text()
    expect(html).toContain('<pre>'+sample+'</pre>')
    expect(html).not.toMatch(/gate-|<script|<iframe/i)
    const download=await send('owner','/'+first+'/download')
    expect(download.status).toBe(200)
    expect(download.headers.get('Content-Disposition')).toContain('attachment')
    expect(download.headers.get('Content-Type')).toBe('application/octet-stream')
    expect(download.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(await download.text()).toBe(sample)
    expect((await send('outsider','/'+first+'/download')).status).toBe(404)

    const bad=await send('owner','',form(blocked,'Inert fixture body','unsupported.pdf','application/pdf'))
    expect(bad.status).toBe(422)
    expect((await bad.json()).status).toBe('blocked')
    const beforeDeniedRead=reads.length
    expect((await send('owner','/'+blocked+'/download')).status).toBe(404)
    expect(reads.length).toBe(beforeDeniedRead)
    failSeal=true
    expect((await send('owner','',form(unavailable))).status).toBe(503)
    failSeal=false
    expect((await send('owner','/'+unavailable+'/preview')).status).toBe(404)
    expect((await send('pa','/'+blocked+'/preview')).status).toBe(404)
    const adminList=await (await send('owner')).json()
    expect(passiveArchivePage.parse(adminList).entries.map(e=>e.status)).toEqual(['sealed','blocked','failed'])
    expect(JSON.stringify(adminList)).not.toMatch(/gate-|sha256|\/authenticated/i)
    expect(passiveArchivePage.parse(await (await send('pa')).json()).entries.map(e=>e.id)).toEqual([first])

    const report=(who:string,suffix='',body?:FormData)=>
      worker.fetch(new Request(origin+'/api/v1/pora/'+role(who)+'/events/'+event+'/report/attachments'+suffix+'?version=1',
        {method:body?'POST':'GET',headers:{Origin:origin,'Cf-Access-Jwt-Assertion':who,Cookie:sessionCookie+'='+token(who)},body}),env)
    expect((await report('owner','',form(reportAttachment))).status).toBe(404)
    expect((await report('pa','',form(reportAttachment))).status).toBe(201)
    expect((await report('owner','/'+reportAttachment+'/preview')).status).toBe(200)
    expect((await report('outsider','/'+reportAttachment+'/download')).status).toBe(404)

    revokeDuringRead=true
    expect((await send('pa','/'+first+'/preview')).status).toBe(404)
    expect(markedRevoked).toBe(true)
    const replacement=Uint8Array.from(objects.get(safeKey)!)
    replacement[0]=65
    objects.set(safeKey,replacement)
    expect((await send('owner','/'+first+'/download')).status).toBe(503)
    expect((await send('owner','/'+first+'/preview')).status).toBe(404)
    expect(passiveArchivePage.parse(await (await send('owner')).json()).entries[0]).toMatchObject({
      id:first,status:'failed',reason:'integrity',
    })
    await db.exec('RESET ROLE')
    expect((await db.query(`SELECT action,count(*)::int n FROM ayn_office.passive_archive_audit GROUP BY action ORDER BY action`)).rows)
      .toEqual([{action:'blocked',n:1},{action:'download',n:1},{action:'failed',n:1},{action:'integrity_failed',n:1},
        {action:'preview',n:2},{action:'quarantined',n:4},{action:'sealed',n:2}])
  }finally{
    releaseQuarantine.resolve()
    await db.close()
  }
},70_000)
