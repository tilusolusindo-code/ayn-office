import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll,beforeAll,expect,it } from 'vitest'
import { sessionCookie } from '../../apps/api/src/access/auth'
import { hashToken } from '../../apps/api/src/access/repository'
import { campaignRuntimePoraContextRoutes } from '../../apps/api/src/campaign/campaign-runtime-pora-context-routes'
import { postgresCampaignRegister } from '../../apps/api/src/campaign/postgres-campaign-register'
import { createPostgresStaging } from '../../apps/api/src/postgres-staging'
import { scopePostgres } from '../../apps/api/src/postgres/request-scope'
import { runtimeCampaignPoraContext,runtimeCampaignPoraContextPath } from '../../packages/contracts/src/campaign-runtime-pora-context'

const migrations=['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
  '0009_staging_iam_agenda_role','0011_staging_delegation_role','0018_pora_report_metadata','0022_staging_request_scope',
  '0023_staging_pora_scoped','0038_campaign_register_runtime']
const people={owner:'1',pa:'2',lead:'3',wrong:'4',other:'5',revoked:'6'} as const
type Person=keyof typeof people
const token=(person:Person)=>people[person].repeat(64)
const expiry=Math.floor(Date.now()/1000)+3600
const identity=(p:Person)=>({subject:p,email:p+'@example.invalid',expiresAt:expiry})
const office='workspace-demo',other='workspace-other',mainEvent='event-main'
const id=(n:number)=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(n).padStart(12,'0')
const campaign=id(1),noCatalog=id(2),cancelled=id(3),accessOnly=id(4),cancelledGroup=id(5)
const origin='https://campaign-context.example.invalid'
const endpoint=(person:Person,workspace=office,campaignId=campaign)=>
  runtimeCampaignPoraContextPath(workspace,person+'-mandate',campaignId)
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
},20_000)
afterAll(async()=>{await db?.close()})

function get(path:string,actor:Person|null='owner',options:{
  gate?:'default'|'off';mode?:'development'|'production';session?:Person;unavailable?:boolean
}={}){
  const headers=new Headers(),session=options.session??actor
  if(actor)headers.set('Cf-Access-Jwt-Assertion',actor)
  if(session)headers.set('Cookie',sessionCookie+'='+token(session))
  const app=campaignRuntimePoraContextRoutes(async subject=>subject&&Object.hasOwn(people,subject)
    ?identity(subject as Person):undefined,
  ()=>{
    if(options.unavailable)throw new Error('Private store debug')
    return db
  },options.gate==='default'?undefined:()=>options.gate!=='off')
  return app.fetch(new Request(origin+path,{headers}),{APP_MODE:options.mode??'development'})
}

it('returns exactly the authorized campaign-owned PORA catalog context, never title, address or inferred location',async()=>{
  const expected={
    campaignId:campaign,eventId:mainEvent,catalogId:'arena-utara',
    locationCatalog:'synthetic',source:'pora_event',scope:'current_campaign_event_context',
  }
  for(const actor of ['owner','pa','lead'] as const){
    const response=await get(endpoint(actor),actor)
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(runtimeCampaignPoraContext.parse(await response.json())).toEqual(expected)
  }
  const outsiderOwn=await get(endpoint('other',other),'other')
  expect(runtimeCampaignPoraContext.parse(await outsiderOwn.json())).toEqual({...expected,catalogId:'taman-selatan'})
  const arbitrary=await get(endpoint('owner')+'?eventId=event-sibling')
  expect(arbitrary.status).toBe(400)
})

it('does not query without a verified eligible staging release/session and masks wrong workspace/event scope',async()=>{
  for(const options of [{gate:'default'},{gate:'off'},{mode:'production'}] as const)
    expect((await get(endpoint('owner'),'owner',{...options,unavailable:true})).status).toBe(404)
  const cases:[Response,number][]=[
    [await get(endpoint('owner'),null,{unavailable:true}),401],
    [await get(endpoint('owner'),'owner',{session:'pa'}),404],
    [await get(endpoint('owner'),'pa'),404],
    [await get(endpoint('wrong'),'wrong'),404],
    [await get(endpoint('other'),'other'),404],
    [await get(endpoint('revoked'),'revoked'),404],
    [await get(endpoint('owner',other)),404],
    [await get(endpoint('owner'),'owner',{unavailable:true}),503],
  ]
  for(const [response,status] of cases){
    expect(response.status).toBe(status)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).not.toHaveProperty('catalogId')
  }
})

it('suppresses unmapped, cancelled, non-PORA and archived contexts and reflects current authorized catalog changes only',async()=>{
  for(const key of [noCatalog,cancelled,accessOnly,cancelledGroup]){
    const result=await get(endpoint('owner',office,key))
    expect(result.status).toBe(404)
    expect(await result.json()).toEqual({error:{code:'not_found'}})
  }
  await db.exec('RESET ROLE')
  try{await db.query("UPDATE ayn_office.pora_events SET synthetic_location_id='balai-utara',version=2 WHERE workspace_id=$1 AND id=$2",
    [office,mainEvent])}
  finally{await db.exec('SET ROLE ayn_staging_iam_agenda')}
  const current=await get(endpoint('owner'))
  expect(runtimeCampaignPoraContext.parse(await current.json())).toMatchObject({catalogId:'balai-utara',scope:'current_campaign_event_context'})
})

it('mounts the same native read through the staging Worker only when the V3.3 flag is set',async()=>{
  const worker=createPostgresStaging(async subject=>subject==='owner'?identity('owner'):undefined,
    ()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}}))
  const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture-context.cloudflareaccess.com',
    ACCESS_AUDIENCE:'a'.repeat(64),AYN_HYPERDRIVE:{connectionString:'postgresql://fixture.invalid/staging'}}
  const request=new Request(origin+endpoint('owner'),{
    headers:{'Cf-Access-Jwt-Assertion':'owner',Cookie:sessionCookie+'='+token('owner')},
  })
  expect((await worker.fetch(request,env)).status).toBe(404)
  const disabledPaths=[
    endpoint('owner').replace(/pora-context$/,'area-coverage'),
    endpoint('owner').replace(/pora-context$/,'reconciliation'),
    '/api/v1/workspaces/'+office+'/gis/owner-mandate/catalog-observations/'+campaign,
  ]
  const stage={...env,ENABLE_POSTGRES_STAGING_V33:'true'}
  for(const path of disabledPaths) {
    const gated=await worker.fetch(new Request(origin+path,{headers:request.headers}),env)
    expect(gated.status).toBe(404)
    expect(await gated.json()).toEqual({error:{code:'not_found'}})
  }
  const noCapture=await worker.fetch(new Request(origin+disabledPaths[2],{headers:request.headers}),stage)
  expect(noCapture.status).toBe(404)
  const noScope=await worker.fetch(new Request(origin+endpoint('owner',other),{headers:request.headers}),stage)
  expect(noScope.status).toBe(404)
  const enabled=await worker.fetch(request,stage)
  expect(enabled.status).toBe(200)
  expect(runtimeCampaignPoraContext.parse(await enabled.json())).toMatchObject({
    campaignId:campaign,eventId:mainEvent,source:'pora_event',locationCatalog:'synthetic',
  })
})
