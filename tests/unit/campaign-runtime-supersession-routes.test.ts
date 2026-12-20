import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll,beforeAll,expect,it } from 'vitest'
import { sessionCookie } from '../../apps/api/src/access/auth'
import { campaignRuntimeSupersessionRoutes } from '../../apps/api/src/campaign/runtime-supersession-routes'
import { runtimeCampaignSuccessor } from '../../packages/contracts/src/campaign-runtime-supersession'
import { hashToken } from '../../apps/api/src/access/repository'
import { postgresCampaignSupersession } from '../../apps/api/src/campaign/postgres-campaign-supersession'
import { postgresCampaignRegister } from '../../apps/api/src/campaign/postgres-campaign-register'
import { scopePostgres } from '../../apps/api/src/postgres/request-scope'

const migrations=['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role',
  '0022_staging_request_scope','0038_campaign_register_runtime','0045_campaign_plan_supersession']
const people={owner:'1',pa:'2',lead:'3',wrong:'4',other:'5',revoked:'6'} as const
type Person=keyof typeof people
const cookie=(who:Person)=>people[who].repeat(64)
const expires=Math.floor(Date.now()/1000)+3600
const office='workspace-demo',outside='other-demo',event='event-demo'
const id=(tail:number)=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(tail).padStart(12,'0')
const campaign=id(1)
const range={from:'2026-01-03',toExclusive:'2026-01-04'}
const draft={
  action:'create',entryId:id(3),requestId:id(4),expectedVersion:0,
  kind:'visit',title:'Kunjungan contoh',startsAt:'2026-01-02T17:00:00.000Z',endsAt:'2026-01-02T18:00:00.000Z',
}
let db:PGlite
const scoped=(who:Person,mandate=who+'-mandate',token=cookie(who))=>scopePostgres(db,who,token,mandate)
const repo=(who:Person,mandate=who+'-mandate',token=cookie(who))=>postgresCampaignRegister(scoped(who,mandate,token))

beforeAll(async()=>{
  db=new PGlite()
  for(const file of migrations)await db.exec(await readFile(new URL('../../database/postgres/'+file+'.sql',import.meta.url),'utf8'))
  await db.query('INSERT INTO ayn_office.workspaces VALUES ($1,$1),($2,$2)',[office,outside])
  await db.query('INSERT INTO ayn_office.access_events VALUES ($1,$2,$2),($1,$3,$3),($4,$2,$2)',[office,event,'other-event',outside])
  for(const person of Object.keys(people) as Person[]){
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[person,person+'@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at,revoked_at) VALUES ($1,$2,1,$3,$4)',
      [await hashToken(cookie(person)),person,expires,person==='revoked'?2:null])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
    ('owner-mandate','owner',$1,NULL,'owner',NULL,1,$5),
    ('pa-mandate','pa',$1,NULL,'assistant','owner-mandate',1,$5),
    ('lead-mandate','lead',$1,$3,'event_lead','pa-mandate',1,$5),
    ('wrong-mandate','wrong',$1,$4,'event_lead','pa-mandate',1,$5),
    ('other-mandate','other',$2,NULL,'owner',NULL,1,$5),
    ('revoked-mandate','revoked',$1,NULL,'owner',NULL,1,$5)`,[office,outside,event,'other-event',expires])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  if(await repo('owner').create(office,{id:campaign,eventId:event,name:'Campaign'})
      !=='recorded')throw new Error('Campaign not created')
  if((await repo('owner').command(office,campaign,draft)).status!=='recorded')throw new Error('Original plan not created')
},20_000)
afterAll(async()=>{await db?.close()})

const amendment={successorId:id(50),requestId:id(51),expectedVersion:1,reasonCode:'schedule_changed',
  kind:'visit',title:'Rencana pengganti',startsAt:'2026-01-03T01:00:00.000Z',endsAt:'2026-01-03T02:00:00.000Z'}


const origin='https://campaign.example.invalid'
const path=(who:Person,entryId=draft.entryId)=>
  '/api/v1/workspaces/'+office+'/mandates/'+who+'-mandate/campaigns/'+campaign+'/register/'+entryId
const post=(body:unknown,from=origin):RequestInit=>({
  method:'POST',headers:{Origin:from,'Content-Type':'application/json'},body:JSON.stringify(body),
})
function send(url:string,who:Person|null='owner',init:RequestInit={},options:{
  gate?:'default'|'denied';mode?:'development'|'production';session?:Person;unavailable?:boolean
}={}){
  const headers=new Headers(init.headers),session=options.session??who
  if(who)headers.set('Cf-Access-Jwt-Assertion',who)
  if(session)headers.set('Cookie',sessionCookie+'='+cookie(session))
  const app=campaignRuntimeSupersessionRoutes(async subject=>subject&&Object.hasOwn(people,subject)
    ?{subject,email:subject+'@example.invalid',expiresAt:expires}:undefined,
  (_env,identity,_hash,mandate)=>{
    if(options.unavailable)throw new Error('Private backend error')
    return postgresCampaignSupersession(scopePostgres(db,identity.subject,session?cookie(session):undefined,mandate))
  },options.gate==='default'?undefined:()=>options.gate!=='denied')
  return app.fetch(new Request(origin+url,{...init,headers}),{APP_MODE:options.mode??'development'})
}

it('returns no capability without explicit stage gate and masks native repository failures',async()=>{
  for(const options of [{gate:'default'},{gate:'denied'},{mode:'production'}] as const){
    expect((await send(path('owner')+'/successor','owner',{}, {...options,unavailable:true})).status).toBe(404)
    expect((await send(path('owner')+'/supersede','owner',post(amendment),{...options,unavailable:true})).status).toBe(404)
  }
  const unavailable=await send(path('owner')+'/successor','owner',{}, {unavailable:true})
  expect(unavailable.status).toBe(503)
  expect(await unavailable.json()).toEqual({error:{code:'unavailable'}})
})

it('confirms native supersession with exact actor, audit and immutable predecessor via real wire',async()=>{
  const read=await send(path('owner')+'/successor')
  expect(read.status).toBe(200)
  expect(runtimeCampaignSuccessor.parse(await read.json())).toEqual({originalEntryId:draft.entryId,successor:null})
  const written=await send(path('lead')+'/supersede','lead',post(amendment))
  expect(written.status).toBe(201)
  expect(await written.json()).toEqual({status:'recorded'})
  const retry=await send(path('lead')+'/supersede','lead',post(amendment))
  expect(retry.status).toBe(200)
  expect(await retry.json()).toEqual({status:'replayed'})
  const pointer=await send(path('owner')+'/successor')
  expect(pointer.headers.get('Cache-Control')).toBe('no-store')
  expect(runtimeCampaignSuccessor.parse(await pointer.json())).toMatchObject({
    originalEntryId:draft.entryId,successor:{id:amendment.successorId,reasonCode:'schedule_changed'},
  })
  expect(await repo('owner').page(office,campaign,range)).toMatchObject({status:'ok',page:{entries:[
    {id:draft.entryId,title:draft.title,status:'cancelled',version:2},
    {id:amendment.successorId,title:amendment.title,status:'planned',version:1},
  ]}})
})

it('rejects stale, invalid and forbidden actions without changing predecessor lineage',async()=>{
  const request=path('lead')+'/supersede'
  const checks:[Response,number][]=[
    [await send(path('owner')+'/successor',null),401],
    [await send(path('owner')+'/successor','owner',{}, {session:'pa'}),404],
    [await send(path('other')+'/successor','other'),404],
    [await send(path('wrong')+'/successor','wrong'),404],
    [await send(path('owner',id(900))+'/successor','owner'),404],
    [await send(path('revoked')+'/supersede','revoked',post(amendment)),404],
    [await send(request,'lead',post({...amendment,requestId:id(80),successorId:id(81)})),409],
    [await send(request,'lead',post(amendment,'https://outside.example.invalid')),403],
    [await send(request+'?unexpected=1','lead',post(amendment)),400],
    [await send(request,'lead',post({...amendment,title:'z'.repeat(2300)})),413],
    [await send(request,'lead',post({...amendment,reasonCode:'unknown'})),400],
    [await send(request,'lead',{method:'POST',headers:{Origin:origin,'Content-Type':'text/plain'},body:'{}'}),400],
  ]
  for(const [response,status] of checks){
    expect(response.status).toBe(status)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  }
  const pointer=await send(path('owner')+'/successor')
  expect(runtimeCampaignSuccessor.parse(await pointer.json()).successor?.id).toBe(amendment.successorId)
})
