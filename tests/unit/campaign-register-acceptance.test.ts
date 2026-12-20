import { readFile,readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { expect,it } from 'vitest'
import { sessionCookie } from '../../apps/api/src/access/auth'
import { hashToken } from '../../apps/api/src/access/repository'
import { createPostgresStaging } from '../../apps/api/src/postgres-staging'
import { runtimeCampaignRegisterPage } from '../../packages/contracts/src/campaign-runtime'
import { runtimeCampaignSourceLinks } from '../../packages/contracts/src/campaign-runtime-source-links'
import { runtimeCampaignCatalogBinding } from '../../packages/contracts/src/campaign-runtime-catalog-binding'

it('C01: runs the synthetic register and links authorized existing sources through the actual private worker mount',async()=>{
  const db=new PGlite()
  const uid=(n:number)=>'40cd2ee0-b175-4f90-8701-'+String(n).padStart(12,'0')
  const office='synthetic-office',outside='synthetic-outside',event='existing-pora'
  const campaign=uid(1),plan=uid(2),closedPlan=uid(3),agenda=uid(4),personal=uid(5),task=uid(6)
  const privateText='Private fixture title and notes must never be copied'
  const origin='https://campaign-acceptance.example.invalid'
  const base=(scope=office,mandate='owner-mandate')=>'/api/v1/workspaces/'+scope+'/mandates/'+mandate+'/campaigns'
  const expiresAt=Math.floor(Date.now()/1000)+3600
  const people={owner:'1',pa:'2',foreign:'3'} as const
  const token=(p:keyof typeof people)=>people[p].repeat(64)
  const identity=(p:keyof typeof people)=>({subject:p,email:p+'@example.invalid',expiresAt})
  const migrations=new URL('../../database/postgres/',import.meta.url)
  const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'acceptance-fixture.cloudflareaccess.com',
    ACCESS_AUDIENCE:'a'.repeat(64),AYN_HYPERDRIVE:{connectionString:'postgresql://fixture.invalid/ayn'},
    ENABLE_POSTGRES_STAGING_V33:'true',ENABLE_POSTGRES_STAGING_CAMPAIGN_LOCATION_BINDING:'true'}
  const worker=createPostgresStaging(async subject=>subject&&Object.hasOwn(people,subject)?identity(subject as keyof typeof people):undefined,
    ()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}}))
  const call=(path:string,who:keyof typeof people='owner',body?:unknown)=>worker.fetch(new Request(origin+path,{
    method:body===undefined?'GET':'POST',headers:{Origin:origin,'Content-Type':'application/json',
      'Cf-Access-Jwt-Assertion':who,Cookie:sessionCookie+'='+token(who)},
    body:body===undefined?undefined:JSON.stringify(body),
  }),env)

  try{
    const names=(await readdir(migrations)).filter(n=>/^\d{4}_.+\.sql$/.test(n)&&!n.startsWith('0002_')&&Number(n.slice(0,4))<=47).sort()
    for(const name of names)await db.exec(await readFile(new URL(name,migrations),'utf8'))
    await db.query('INSERT INTO ayn_office.workspaces VALUES ($1,$1),($2,$2)',[office,outside])
    for(const p of Object.keys(people) as (keyof typeof people)[]){
      await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[p,identity(p).email])
      await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',[await hashToken(token(p)),p,expiresAt])
    }
    await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
      ('owner-mandate','owner',$1,NULL,'owner',NULL,1,$3),
      ('pa-mandate','pa',$1,NULL,'assistant','owner-mandate',1,$3),
      ('foreign-mandate','foreign',$2,NULL,'owner',NULL,1,$3)`,[office,outside,expiresAt])
    await db.query(`INSERT INTO ayn_office.pora_programs
      (workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      VALUES ($1,'program-fixture','Synthetic PORA',$2,'owner-mandate','owner-mandate',1,1)`,[office,privateText])
    await db.query(`INSERT INTO ayn_office.pora_events
      (workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,status,
      created_by_mandate_id,updated_by_mandate_id,created_at,updated_at,synthetic_location_id)
      VALUES ($1,$2,'program-fixture','Existing PORA',$3,'Private venue',1000,2000,'active','owner-mandate','owner-mandate',1,1,'arena-utara')`,
    [office,event,privateText])
    for(const [key,visibility] of [[agenda,'office'],[personal,'principal']])
      await db.query(`INSERT INTO ayn_office.agenda_entries
        (workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by)
        VALUES ($1,$2,'owner',$3,$4,'Private agenda venue',$4,1,2,'scheduled',1,1,1,'owner')`,[office,key,visibility,privateText])
    await db.query(`INSERT INTO ayn_office.team_tasks
      (id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,title,description,due_at,created_at)
      VALUES ($1,'pa-mandate','owner-mandate','owner-mandate',$2,$2,$3,1)`,[task,privateText,expiresAt-60])
    const sourceState=async()=>JSON.stringify(await Promise.all([
      db.query("SELECT to_jsonb(e)::text AS row FROM ayn_office.pora_events e ORDER BY workspace_id,id"),
      db.query("SELECT to_jsonb(a)::text AS row FROM ayn_office.agenda_entries a ORDER BY workspace_id,id"),
      db.query("SELECT to_jsonb(t)::text AS row FROM ayn_office.team_tasks t ORDER BY id"),
    ]).then(r=>r.map(x=>x.rows)))
    const before=await sourceState()
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect((await call(base(),'owner',{id:uid(99),eventId:'does-not-exist',name:'No new PORA'})).status).toBe(404)
    expect((await call(base(),'owner',{id:campaign,eventId:event,name:'Campaign synthetic'})).status).toBe(201)
    const commands=base()+'/'+campaign+'/commands'
    const make=(entryId:string,requestId:string,kind:'visit'|'activity',startsAt:string,endsAt:string)=>({
      action:'create',entryId,requestId,expectedVersion:0,kind,title:'Synthetic plan',startsAt,endsAt,
    })
    expect((await call(commands,'owner',make(plan,uid(11),'visit','2026-01-02T17:00:00.000Z','2026-01-02T18:00:00.000Z'))).status).toBe(201)
    expect((await call(commands,'owner',make(closedPlan,uid(12),'activity','2026-01-02T18:00:00.000Z','2026-01-02T19:00:00.000Z'))).status).toBe(201)
    expect((await call(commands,'owner',{action:'complete',entryId:closedPlan,requestId:uid(13),expectedVersion:1,
      occurredAt:'2026-01-02T19:00:00.000Z',evidenceCode:'activity_confirmed'})).status).toBe(200)
    const register=base()+'/'+campaign+'/register'
    const filtered=async(query:string)=>runtimeCampaignRegisterPage.parse(await (await call(register+query)).json())
    const period='?from=2026-01-03&toExclusive=2026-01-04'
    const values=await filtered(period)
    expect(values).toMatchObject({id:campaign,eventId:event,timezone:'Asia/Jakarta',
      entries:[{id:plan,status:'planned',kind:'visit',actual:null},{id:closedPlan,status:'completed',kind:'activity',actual:{evidenceCode:'activity_confirmed'}}]})
    expect((await filtered(period+'&kind=visit&status=planned')).entries.map(x=>x.id)).toEqual([plan])
    expect((await filtered('?from=2026-01-02&toExclusive=2026-01-03')).entries).toEqual([])
    expect((await call(base(outside,'foreign-mandate')+'/'+campaign+'/register'+period,'foreign')).status).toBe(404)

    const entryPath=register+'/'+plan
    expect((await call(entryPath+'/links','owner',{kind:'agenda',sourceId:personal,requestId:uid(15)})).status).toBe(404)
    for(const [kind,sourceId,requestId] of [['agenda',agenda,uid(16)],['task',task,uid(17)]])
      expect((await call(entryPath+'/links','owner',{kind,sourceId,requestId})).status).toBe(201)
    const links=runtimeCampaignSourceLinks.parse(await (await call(entryPath+'/links')).json())
    expect(links.links).toMatchObject([{id:agenda},{id:task}])
    const location=entryPath+'/location-binding'
    const preview=runtimeCampaignCatalogBinding.parse(await (await call(location)).json())
    expect(preview.current).toMatchObject({eventId:event,catalogId:'arena-utara',canBind:true})
    const input={requestId:uid(18),sourceEventId:event,sourceVersion:preview.current.sourceVersion,
      catalogId:preview.current.catalogId,confirmed:true}
    expect((await call(location,'owner',input)).status).toBe(201)
    expect((await call(location,'owner',input)).status).toBe(200)
    expect((await call(base(office,'pa-mandate')+'/'+campaign+'/register/'+plan+'/location-binding','pa')).status).toBe(404)
    const evidence=runtimeCampaignCatalogBinding.parse(await (await call(location)).json())
    expect(evidence).toMatchObject({interpretation:'confirmed_catalog_binding_not_visit_evidence',
      current:{canBind:false},recorded:{eventId:event,catalogId:'arena-utara'}})
    expect(JSON.stringify({values,links,evidence})).not.toContain(privateText)
    await db.exec('RESET ROLE')
    expect(await sourceState()).toBe(before)
  }finally{await db.close()}
},40_000)
