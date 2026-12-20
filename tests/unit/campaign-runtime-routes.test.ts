import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll,beforeAll,expect,it } from 'vitest'
import { sessionCookie } from '../../apps/api/src/access/auth'
import { hashToken } from '../../apps/api/src/access/repository'
import { campaignRuntimeRoutes } from '../../apps/api/src/campaign/runtime-routes'
import { postgresCampaignRegister } from '../../apps/api/src/campaign/postgres-campaign-register'
import { scopePostgres } from '../../apps/api/src/postgres/request-scope'
import { runtimeCampaignRegisterPage } from '../../packages/contracts/src/campaign-runtime'

const migrations=['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role',
  '0022_staging_request_scope','0038_campaign_register_runtime']
const personas={owner:'1',pa:'2',lead:'3',wrong:'4',other:'5'} as const
type Persona=keyof typeof personas
const token=(person:Persona)=>personas[person].repeat(64)
const expires=Math.floor(Date.now()/1000)+3600
const id=(tail:number)=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(tail).padStart(12,'0')
const origin='https://campaign.example.invalid',workspace='workspace-demo'
const base=(person:Persona,scope=workspace)=>
  '/api/v1/workspaces/'+scope+'/mandates/'+person+'-mandate/campaigns'
const campaign={id:id(1),eventId:'event-demo',name:'Campaign demo'}
const createPlan={
  action:'create',entryId:id(2),requestId:id(3),expectedVersion:0,kind:'visit',title:'Agenda sintetis',
  startsAt:'2026-01-02T17:00:00.000Z',endsAt:'2026-01-02T18:00:00.000Z',
}
const completePlan={
  action:'complete',entryId:createPlan.entryId,requestId:id(4),expectedVersion:1,
  occurredAt:'2026-01-03T10:00:00.000Z',evidenceCode:'activity_confirmed',
}
const actions=(person:Persona)=>base(person)+'/'+campaign.id+'/commands'
const register=(person:Persona)=>base(person)+'/'+campaign.id+'/register?from=2026-01-03&toExclusive=2026-01-04'
let db:PGlite

beforeAll(async()=>{
  db=new PGlite()
  for(const file of migrations)await db.exec(await readFile(new URL('../../database/postgres/'+file+'.sql',import.meta.url),'utf8'))
  await db.exec(`
    INSERT INTO ayn_office.workspaces VALUES ('workspace-demo','Demo'),('other-demo','Other');
    INSERT INTO ayn_office.access_events VALUES ('workspace-demo','event-demo','Main'),
      ('workspace-demo','wrong-event','Other event'),('other-demo','event-demo','Other workspace');
  `)
  for(const person of Object.keys(personas) as Persona[]){
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[person,person+'@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at,revoked_at) VALUES ($1,$2,1,$3,NULL)',
      [await hashToken(token(person)),person,expires])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
    ('owner-mandate','owner','workspace-demo',NULL,'owner',NULL,1,$1),
    ('pa-mandate','pa','workspace-demo',NULL,'assistant','owner-mandate',1,$1),
    ('lead-mandate','lead','workspace-demo','event-demo','event_lead','pa-mandate',1,$1),
    ('wrong-mandate','wrong','workspace-demo','wrong-event','event_lead','pa-mandate',1,$1),
    ('other-mandate','other','other-demo',NULL,'owner',NULL,1,$1)`,[expires])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
},20_000)
afterAll(async()=>{await db?.close()})

const post=(body:unknown,source=origin):RequestInit=>({
  method:'POST',headers:{Origin:source,'Content-Type':'application/json'},body:JSON.stringify(body),
})
type Gate='enabled'|'default'|'denied'
function send(path:string,person:Persona|null='owner',init:RequestInit={},options:{
  gate?:Gate;mode?:'development'|'production';sessionAs?:Persona;dbUnavailable?:boolean
}={}) {
  const headers=new Headers(init.headers)
  const session=options.sessionAs??person
  if(person)headers.set('Cf-Access-Jwt-Assertion',person)
  if(session)headers.set('Cookie',sessionCookie+'='+token(session))
  const fixture=campaignRuntimeRoutes(async subject=>subject&&Object.hasOwn(personas,subject)
    ?{subject,email:subject+'@example.invalid',expiresAt:expires}:undefined,
  (_env,identity,_idHash,mandate)=>{
    if(options.dbUnavailable)throw new Error('private debug fixture')
    return postgresCampaignRegister(scopePostgres(db,identity.subject,session?token(session):undefined,mandate))
  }, options.gate==='default'?undefined:()=>options.gate!=='denied')
  return fixture.fetch(new Request(origin+path,{...init,headers}),{APP_MODE:options.mode??'development'})
}

it('requires explicit stage release; default, denied, or production does not open a repository',async()=>{
  for(const check of [
    {gate:'default',dbUnavailable:true},
    {gate:'denied',dbUnavailable:true},
    {mode:'production',dbUnavailable:true},
  ] as const){
    const response=await send(base('owner'),'owner',post(campaign),check)
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({error:{code:'not_found'}})
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  }
  expect((await send(register('owner'))).status).toBe(404)
  const unavailable=await send(register('owner'),'owner',{}, {dbUnavailable:true})
  expect(unavailable.status).toBe(503)
  expect(await unavailable.json()).toEqual({error:{code:'unavailable'}})
})

it('runs owner setup and event-scoped commands through real restricted PostgreSQL role; reads current typed projection',async()=>{
  expect((await send(base('pa'),'pa',post(campaign))).status).toBe(404)
  const created=await send(base('owner'),'owner',post(campaign))
  expect(created.status).toBe(201)
  expect(await created.json()).toEqual({status:'recorded'})
  expect((await send(base('owner'),'owner',post(campaign))).status).toBe(200)
  expect((await send(actions('lead'),'lead',post(createPlan))).status).toBe(201)
  expect((await send(actions('lead'),'lead',post(createPlan))).status).toBe(200)
  const completed=await send(actions('lead'),'lead',post(completePlan))
  expect(completed.status).toBe(200)
  expect(await completed.json()).toEqual({status:'recorded',version:2})
  expect((await send(actions('lead'),'lead',post({...completePlan,requestId:id(100)}))).status).toBe(409)
  const page=await send(register('owner')+'&status=completed')
  expect(page.status).toBe(200)
  expect(page.headers.get('Cache-Control')).toBe('no-store')
  expect(runtimeCampaignRegisterPage.parse(await page.json())).toMatchObject({
    id:campaign.id,timezone:'Asia/Jakarta',next:null,entries:[{
      id:createPlan.entryId,status:'completed',version:2,actual:{evidenceCode:'activity_confirmed'},
    }],
  })
})

it('rejects wrong sessions, sibling event, cross-tenant and malformed or oversized writes without side effects',async()=>{
  const malformed={...createPlan,entryId:id(20),requestId:id(21)}
  const results: [Response,number][]=[
    [await send(register('owner'),null),401],
    [await send(register('owner'),'owner',{}, {sessionAs:'pa'}),404],
    [await send(register('wrong'),'wrong'),404],
    [await send(register('other'),'other'),404],
    [await send(actions('wrong'),'wrong',post(malformed)),404],
    [await send(actions('lead'),'lead',post(malformed,'https://out.example.invalid')),403],
    [await send(actions('lead'),'lead',post({...malformed,title:'x'.repeat(2_300)})),413],
    [await send(actions('lead'),'lead',post({...malformed,unexpected:true})),400],
    [await send(actions('lead'),'lead',{method:'POST',headers:{Origin:origin,'Content-Type':'text/plain'},body:'{}'}),400],
    [await send(actions('lead')+'?ignored=1','lead',post(malformed)),400],
    [await send(register('owner')+'&from=2026-01-04'),400],
    [await send(register('owner')+'&other=current'),400],
  ]
  for(const [res,status] of results){
    expect(res.status).toBe(status)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  }
  const page=await send(register('owner'))
  expect(runtimeCampaignRegisterPage.parse(await page.json()).entries.map(x=>x.id)).toEqual([createPlan.entryId])
})
