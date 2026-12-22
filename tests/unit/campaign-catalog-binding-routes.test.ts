import { createPostgresStaging } from '../../apps/api/src/postgres-staging'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll,beforeAll,expect,it } from 'vitest'
import { sessionCookie } from '../../apps/api/src/access/auth'
import { hashToken } from '../../apps/api/src/access/repository'
import { campaignCatalogBindingRoutes } from '../../apps/api/src/campaign/campaign-catalog-binding-routes'
import { postgresCampaignRegister } from '../../apps/api/src/campaign/postgres-campaign-register'
import { scopePostgres } from '../../apps/api/src/postgres/request-scope'
import { runtimeCampaignCatalogBinding } from '../../packages/contracts/src/campaign-runtime-catalog-binding'

const migrations=['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
  '0009_staging_iam_agenda_role','0011_staging_delegation_role','0018_pora_report_metadata','0022_staging_request_scope',
  '0023_staging_pora_scoped','0038_campaign_register_runtime','0047_campaign_entry_catalog_bindings']
const people={owner:'1',pa:'2',lead:'3',wrong:'4',other:'5',revoked:'6'} as const
type Person=keyof typeof people
const token=(person:Person)=>people[person].repeat(64)
const expiry=Math.floor(Date.now()/1000)+3600
const identity=(p:Person)=>({subject:p,email:p+'@example.invalid',expiresAt:expiry})
const office='workspace-demo',other='workspace-other',mainEvent='event-main'
const id=(n:number)=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(n).padStart(12,'0')
const campaign=id(1),noCatalog=id(2),cancelled=id(3),accessOnly=id(4),cancelledGroup=id(5)
const origin='https://campaign-context.example.invalid'
const openEntry=id(110),closedEntry=id(111),unknownSourceEntry=id(112)
const endpoint=(person:Person,entry=openEntry,workspace=office,campaignId=campaign)=>
  '/api/v1/workspaces/'+workspace+'/mandates/'+person+'-mandate/campaigns/'+campaignId+'/register/'+entry+'/location-binding'
const preview={sourceEventId:mainEvent,sourceVersion:'1',catalogId:'arena-utara',confirmed:true,requestId:id(200)}
const accepted={...preview,sourceVersion:'9007199254740993',catalogId:'balai-utara'}
let db:PGlite

beforeAll(async()=>{
  db=new PGlite()
  for(const migration of migrations)await db.exec(await readFile(new URL('../../database/postgres/'+migration+'.sql',import.meta.url),'utf8'))
  await db.query('INSERT INTO ayn_office.workspaces VALUES($1,$1),($2,$2)',[office,other])
  for(const p of Object.keys(people) as Person[]){
    await db.query('INSERT INTO ayn_office.identities VALUES($1,$2,1)',[p,identity(p).email])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at,revoked_at) VALUES($1,$2,1,$3,$4)',
      [await hashToken(token(p)),p,expiry,p==='revoked'?2:null])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
    ('owner-mandate','owner',$1,'owner',NULL,1,$3),
    ('pa-mandate','pa',$1,'assistant','owner-mandate',1,$3),
    ('other-mandate','other',$2,'owner',NULL,1,$3),
    ('revoked-mandate','revoked',$1,'owner',NULL,1,$3)`,[office,other,expiry])
  for(const [w,program,author,status] of [[office,'pora-program','owner','active'],[office,'pora-ended','owner','cancelled'],
    [other,'pora-program','other','active']] as const) {
    await db.query(`INSERT INTO ayn_office.pora_programs
      (workspace_id,id,name,description,status,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      VALUES($1,$2,'Fixture title','No content disclosure',$3,$4,$4,1,1)`,[w,program,status,author+'-mandate'])
  }
  for(const [w,event,program,author,location,status] of [
    [office,mainEvent,'pora-program','owner','arena-utara','active'],
    [office,'event-unmapped','pora-program','owner',null,'active'],
    [office,'event-cancelled','pora-program','owner','arena-utara','cancelled'],
    [office,'event-sibling','pora-program','owner','taman-selatan','active'],
    [office,'event-in-cancelled-program','pora-ended','owner','arena-utara','active'],
    [other,mainEvent,'pora-program','other','taman-selatan','active'],
  ] as const){
    await db.query(`INSERT INTO ayn_office.pora_events
      (workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,status,
        created_by_mandate_id,updated_by_mandate_id,created_at,updated_at,synthetic_location_id)
      VALUES($1,$2,$3,'Identical title','Sensitive fixture','Same venue in every case',1000,2000,$4,$5,$5,1,1,$6)`,
    [w,event,program,status,author+'-mandate',location])
  }
  await db.query("INSERT INTO ayn_office.access_events VALUES($1,'event-access-only','Not PORA')",[office])
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
    ('lead-mandate','lead',$1,$2,'event_lead','pa-mandate',1,$3),
    ('wrong-mandate','wrong',$1,'event-sibling','event_lead','pa-mandate',1,$3)`,[office,mainEvent,expiry])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  for(const [w,actor,key,event] of [
    [office,'owner',campaign,mainEvent],[office,'owner',noCatalog,'event-unmapped'],
    [office,'owner',cancelled,'event-cancelled'],[office,'owner',accessOnly,'event-access-only'],
    [office,'owner',cancelledGroup,'event-in-cancelled-program'],[other,'other',campaign,mainEvent],
  ] as const){
    expect(await postgresCampaignRegister(scopePostgres(db,actor,token(actor),actor+'-mandate')).create(w,{
      id:key,eventId:event,name:'Identical campaign',
    })).toBe('recorded')
  }
  const repo=postgresCampaignRegister(scopePostgres(db,'owner',token('owner'),'owner-mandate'))
  for(const [n,entry,key] of [[110,openEntry,campaign],[111,closedEntry,campaign],[112,unknownSourceEntry,noCatalog]] as const)
    expect(await repo.command(office,key,{action:'create',entryId:entry,requestId:id(n+100),expectedVersion:0,kind:'visit',
      title:'Synthetic planned entry',startsAt:'2026-01-02T17:00:00.000Z',endsAt:'2026-01-02T18:00:00.000Z'}))
      .toMatchObject({status:'recorded'})
  expect(await repo.command(office,campaign,{action:'cancel',entryId:closedEntry,requestId:id(250),expectedVersion:1}))
    .toMatchObject({status:'recorded'})
},20_000)
afterAll(async()=>{await db?.close()})

const post=(body:unknown,source=origin):RequestInit=>({
  method:'POST',headers:{Origin:source,'Content-Type':'application/json'},body:JSON.stringify(body),
})
function send(path:string,actor:Person|null='owner',init:RequestInit={},options:{
  gate?:'default'|'off';mode?:'development'|'production';session?:Person;unavailable?:boolean
}={}){
  const headers=new Headers(init.headers),session=options.session??actor
  if(actor)headers.set('Cf-Access-Jwt-Assertion',actor)
  if(session)headers.set('Cookie',sessionCookie+'='+token(session))
  const routes=campaignCatalogBindingRoutes(async subject=>subject&&Object.hasOwn(people,subject)
    ?identity(subject as Person):undefined,
  ()=>{
    if(options.unavailable)throw new Error('private DB error')
    return db
  },options.gate==='default'?undefined:()=>options.gate!=='off')
  return routes.fetch(new Request(origin+path,{...init,headers}),{APP_MODE:options.mode??'development'})
}
async function page(entry=openEntry){
  const response=await send(endpoint('owner',entry))
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  return runtimeCampaignCatalogBinding.parse(await response.json())
}
async function changeLocation(catalog:string,version:string) {
  await db.exec('RESET ROLE')
  try{await db.query('UPDATE ayn_office.pora_events SET synthetic_location_id=$1,version=$2 WHERE workspace_id=$3 AND id=$4',
    [catalog,version,office,mainEvent])}
  finally{await db.exec('SET ROLE ayn_staging_iam_agenda')}
}

it('requires both release opt-ins through the actual Worker entry point',async()=>{
  const worker=createPostgresStaging(async subject=>subject==='owner'?identity('owner'):undefined,
    ()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}}))
  const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture-binding.cloudflareaccess.com',
    ACCESS_AUDIENCE:'a'.repeat(64),AYN_HYPERDRIVE:{connectionString:'postgresql://fixture.invalid/staging'}}
  const request=new Request(origin+endpoint('owner'),{
    headers:{'Cf-Access-Jwt-Assertion':'owner',Cookie:sessionCookie+'='+token('owner')},
  })
  for(const gate of [{},{ENABLE_POSTGRES_STAGING_V33:'true'},{ENABLE_POSTGRES_STAGING_CAMPAIGN_LOCATION_BINDING:'true'}]) {
    const missing=await worker.fetch(request,{...env,...gate})
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({error:{code:'not_found'}})
  }
  const enabled=await worker.fetch(request,{...env,
    ENABLE_POSTGRES_STAGING_V33:'true',ENABLE_POSTGRES_STAGING_CAMPAIGN_LOCATION_BINDING:'true'})
  expect(enabled.status).toBe(200)
  expect(runtimeCampaignCatalogBinding.safeParse(await enabled.json()).success).toBe(true)
})

it('derives the exact event for an open plan and keeps disabled and out-of-scope mounted paths explicitly 404',async()=>{
  const path=endpoint('owner')
  expect(await page()).toMatchObject({campaignId:campaign,entryId:openEntry,recorded:null,
    current:{eventId:mainEvent,sourceVersion:'1',catalogId:'arena-utara',canBind:true},
    interpretation:'confirmed_catalog_binding_not_visit_evidence'})
  for(const opts of [{gate:'default'},{gate:'off'},{mode:'production'}] as const){
    expect((await send(path,'owner',{}, {...opts,unavailable:true})).status).toBe(404)
    expect((await send(path,'owner',post(preview), {...opts,unavailable:true})).status).toBe(404)
  }
  for(const response of [
    await send(path,'owner',{},{session:'pa'}),
    await send(endpoint('owner','not-valid')),
    await send(endpoint('lead'),'lead'),
    await send(endpoint('pa'),'pa'),
    await send(endpoint('wrong'),'wrong'),
    await send(endpoint('revoked'),'revoked'),
    await send(endpoint('other',openEntry,other),'other'),
    await send(endpoint('owner',unknownSourceEntry,office,noCatalog)),
  ]){
    expect(response.status).toBe(404)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({error:{code:'not_found'}})
  }
  expect((await send(path,null)).status).toBe(401)
  expect((await send(path+'?event=event-sibling')).status).toBe(400)
})

it('rejects stale reviews and requires explicit same-origin confirmation before append-only binding',async()=>{
  const path=endpoint('owner')
  await changeLocation('balai-utara','9007199254740993')
  for(const [response,wanted] of [
    [await send(path,'owner',post(preview)),409],
    [await send(path,'owner',post({...accepted,sourceEventId:'event-sibling'})),404],
    [await send(path,'owner',post({...accepted,confirmed:false})),400],
    [await send(path,'owner',post(accepted,'https://different.example.invalid')),403],
    [await send(path,'owner',post({...accepted,sourceEventId:'x'.repeat(2200)})),413],
    [await send(path,'owner',{method:'POST',headers:{Origin:origin,'Content-Type':'text/plain'},body:'{}'}),400],
    [await send(endpoint('owner',closedEntry),'owner',post(accepted)),409],
  ] as const)expect(response.status).toBe(wanted)
  expect((await page()).recorded).toBeNull()
  expect((await page(closedEntry)).current.canBind).toBe(false)
  const recorded=await send(path,'owner',post(accepted))
  expect(recorded.status).toBe(201)
  expect(await recorded.json()).toEqual({status:'recorded'})
  const result=await page()
  expect(result).toMatchObject({
    current:{canBind:false},recorded:{eventId:mainEvent,catalogId:'balai-utara',sourceVersion:'9007199254740993',planVersion:1},
  })
  expect(Date.parse(result.recorded?.confirmedAt??'')).toBeGreaterThan(0)
  expect(JSON.stringify(result)).not.toContain('Sensitive fixture')
  await expect(scopePostgres(db,'owner',token('owner'),'owner-mandate')
    .query('DELETE FROM ayn_office.campaign_entry_catalog_bindings')).rejects.toMatchObject({code:'42501'})
})

it('retains the original recorded catalog and time across source edits and fixed replay',async()=>{
  const path=endpoint('owner'),previous=(await page()).recorded
  await changeLocation('taman-selatan','9007199254740994')
  const current=await page()
  expect(current.current).toMatchObject({sourceVersion:'9007199254740994',catalogId:'taman-selatan',canBind:false})
  expect(current.recorded).toEqual(previous)
  const replay=await send(path,'owner',post(accepted))
  expect(replay.status).toBe(200)
  expect(await replay.json()).toEqual({status:'replayed'})
  expect((await send(path,'owner',post({...accepted,sourceVersion:'9007199254740994',catalogId:'taman-selatan',requestId:id(202)}))).status).toBe(409)
  await db.exec('RESET ROLE')
  try{
    await db.query("UPDATE ayn_office.pora_events SET status='cancelled',version=9007199254740995 WHERE workspace_id=$1 AND id=$2",[office,mainEvent])
    expect((await db.query("SELECT source_version::text,catalog_id FROM ayn_office.campaign_entry_catalog_bindings")).rows)
      .toEqual([{source_version:'9007199254740993',catalog_id:'balai-utara'}])
  }finally{await db.exec('SET ROLE ayn_staging_iam_agenda')}
  expect((await send(path)).status).toBe(404)
  expect((await send(path,'owner',post(accepted))).status).toBe(404)
})
