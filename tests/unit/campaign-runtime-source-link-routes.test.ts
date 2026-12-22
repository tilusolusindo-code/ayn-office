import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll,beforeAll,expect,it } from 'vitest'
import { sessionCookie } from '../../apps/api/src/access/auth'
import { campaignRuntimeSourceLinksRoutes } from '../../apps/api/src/campaign/runtime-source-link-routes'
import { runtimeCampaignSourceLinks } from '../../packages/contracts/src/campaign-runtime-source-links'
import { hashToken } from '../../apps/api/src/access/repository'
import { postgresCampaignRegister } from '../../apps/api/src/campaign/postgres-campaign-register'
import { postgresCampaignSourceLinks } from '../../apps/api/src/campaign/postgres-campaign-source-links'
import { scopePostgres } from '../../apps/api/src/postgres/request-scope'

const migrations=[
  '0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda','0009_staging_iam_agenda_role',
  '0011_staging_delegation_role','0012_team_task_attachments','0013_staging_attachments_role','0014_team_core',
  '0016_team_collaboration','0022_staging_request_scope','0025_staging_team_scoped',
  '0038_campaign_register_runtime','0042_campaign_source_links',
]
const people={owner:'1',pa:'2',lead:'3',wrong:'4',other:'5',revoked:'6'} as const
type Person=keyof typeof people
const token=(person:Person)=>people[person].repeat(64)
const expires=Math.floor(Date.now()/1000)+3600
const mandate=(p:Person)=>p+'-mandate'
const office='workspace-demo',outside='workspace-other',mainEvent='event-demo'
const id=(n:number)=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(n).padStart(12,'0')
const campaign=id(1),entry=id(2)
const officeAgenda=id(100),principalAgenda=id(101),foreignAgenda=id(102)
const paTask=id(200),leadTask=id(201),siblingTask=id(202),foreignTask=id(203)
const text='Never publish the fixture source text'
const agendaLink={kind:'agenda',sourceId:officeAgenda,requestId:id(400)}
const taskLink={kind:'task',sourceId:paTask,requestId:id(401)}
let db:PGlite
const scoped=(person:Person,selected=mandate(person),session=token(person))=>scopePostgres(db,person,session,selected)

beforeAll(async()=>{
  db=new PGlite()
  for(const m of migrations)await db.exec(await readFile(new URL('../../database/postgres/'+m+'.sql',import.meta.url),'utf8'))
  await db.query('INSERT INTO ayn_office.workspaces VALUES ($1,$1),($2,$2)',[office,outside])
  await db.query('INSERT INTO ayn_office.access_events VALUES ($1,$2,$2),($1,$3,$3),($4,$2,$2)',
    [office,mainEvent,'event-sibling',outside])
  for(const person of Object.keys(people) as Person[]){
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[person,person+'@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at,revoked_at) VALUES ($1,$2,1,$3,$4)',
      [await hashToken(token(person)),person,expires,person==='revoked'?2:null])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
    ('owner-mandate','owner',$1,NULL,'owner',NULL,1,$5),
    ('pa-mandate','pa',$1,NULL,'assistant','owner-mandate',1,$5),
    ('lead-mandate','lead',$1,$3,'event_lead','pa-mandate',1,$5),
    ('wrong-mandate','wrong',$1,$4,'event_lead','pa-mandate',1,$5),
    ('other-mandate','other',$2,NULL,'owner',NULL,1,$5),
    ('revoked-mandate','revoked',$1,NULL,'owner',NULL,1,$5)`,[office,outside,mainEvent,'event-sibling',expires])
  for(const [w,source,owner,visibility] of [[office,officeAgenda,'owner','office'],[office,principalAgenda,'owner','principal'],
    [outside,foreignAgenda,'other','office']] as const)
    await db.query(`INSERT INTO ayn_office.agenda_entries
      (workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by)
      VALUES($1,$2,$3,$4,$5,'Fixture',$5,1,2,'scheduled',1,1,1,$3)`,[w,source,owner,visibility,text])
  for(const [source,assignee,creator] of [[paTask,'pa','owner'],[leadTask,'lead','pa'],[siblingTask,'wrong','pa'],
    [foreignTask,'other','other']] as const)
    await db.query(`INSERT INTO ayn_office.team_tasks
      (id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,title,description,due_at,created_at)
      VALUES ($1,$2,$3,$3,$4,$4,$5,1)`,[source,mandate(assignee),mandate(creator),text,expires-50])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  const register=postgresCampaignRegister(scoped('owner'))
  if(await register.create(office,{id:campaign,eventId:mainEvent,name:'Campaign latihan'})!=='recorded')
    throw new Error('Campaign setup failed')
  if((await register.command(office,campaign,{
    action:'create',entryId:entry,requestId:id(3),expectedVersion:0,kind:'visit',title:'Synthetic plan',
    startsAt:'2026-01-02T17:00:00.000Z',endsAt:'2026-01-02T18:00:00.000Z',
  })).status!=='recorded')throw new Error('Campaign plan setup failed')
},20_000)
afterAll(async()=>{await db?.close()})

const origin='https://campaign.example.invalid'
const endpoint=(who:Person,workspace=office,selectedEntry=entry)=>
  '/api/v1/workspaces/'+workspace+'/mandates/'+mandate(who)+'/campaigns/'+campaign+'/register/'+selectedEntry+'/links'
const post=(body:unknown,source=origin):RequestInit=>({
  method:'POST',headers:{Origin:source,'Content-Type':'application/json'},body:JSON.stringify(body),
})
type Mode='production'|'development'
function request(path:string,who:Person|null='owner',init:RequestInit={},options:{
  gate?:'default'|'denied';mode?:Mode;session?:Person;dbUnavailable?:boolean
}={}) {
  const h=new Headers(init.headers),session=options.session??who
  if(who)h.set('Cf-Access-Jwt-Assertion',who)
  if(session)h.set('Cookie',sessionCookie+'='+token(session))
  const app=campaignRuntimeSourceLinksRoutes(async subject=>subject&&Object.hasOwn(people,subject)
    ?{subject,email:subject+'@example.invalid',expiresAt:expires}:undefined,
  (_env,identity,_hash,selected)=>{
    if(options.dbUnavailable)throw new Error('Private DB case')
    return postgresCampaignSourceLinks(scopePostgres(db,identity.subject,session?token(session):undefined,selected))
  },options.gate==='default'?undefined:()=>options.gate!=='denied')
  return app.fetch(new Request(origin+path,{...init,headers:h}),{APP_MODE:options.mode??'development'})
}
async function page(person:Person){
  const result=await request(endpoint(person),person)
  expect(result.status).toBe(200)
  expect(result.headers.get('Cache-Control')).toBe('no-store')
  return runtimeCampaignSourceLinks.parse(await result.json())
}

it('keeps runtime links closed without explicit staging release and never exposes unexpected errors',async()=>{
  const route=endpoint('owner')
  for(const state of [
    {gate:'default',dbUnavailable:true},
    {gate:'denied',dbUnavailable:true},
    {mode:'production',dbUnavailable:true},
  ] as const) {
    expect((await request(route,'owner',{},state)).status).toBe(404)
    expect((await request(route,'owner',post(agendaLink),state)).status).toBe(404)
  }
  const error=await request(route,'owner',{}, {dbUnavailable:true})
  expect(error.status).toBe(503)
  expect(await error.json()).toEqual({error:{code:'unavailable'}})
  expect(await page('owner')).toMatchObject({campaignId:campaign,entryId:entry,links:[]})
})

it('runs owner-only exact association create/replay and independent authorized GET through the restrictive database role',async()=>{
  const created=await request(endpoint('owner'),'owner',post(agendaLink))
  expect(created.status).toBe(201)
  expect(await created.json()).toEqual({status:'recorded'})
  const replayed=await request(endpoint('owner'),'owner',post(agendaLink))
  expect(replayed.status).toBe(200)
  expect(await replayed.json()).toEqual({status:'replayed'})
  expect((await request(endpoint('owner'),'owner',post({...agendaLink,requestId:id(505)}))).status).toBe(409)
  expect((await request(endpoint('owner'),'owner',post(taskLink))).status).toBe(201)
  const visible=await page('owner')
  expect(visible.links).toMatchObject([{id:officeAgenda},{id:paTask}])
  expect(JSON.stringify(visible)).not.toContain(text)
  expect((await page('lead')).links).toEqual([])
  expect((await page('pa')).links).toHaveLength(2)
})

it('validates origin, body, scope and masks links after source visibility changes',async()=>{
  const route=endpoint('owner')
  const tests:[Response,number][]=[
    [await request(route,null),401],
    [await request(route,'owner',{}, {session:'pa'}),404],
    [await request(endpoint('wrong'),'wrong'),404],
    [await request(endpoint('other'),'other'),404],
    [await request(endpoint('revoked'),'revoked'),404],
    [await request(endpoint('owner',office,id(900)),'owner'),404],
    [await request(endpoint('pa'),'pa',post(taskLink)),404],
    [await request(route,'owner',post({...agendaLink,sourceId:principalAgenda,requestId:id(501)})),404],
    [await request(route,'owner',post({...agendaLink,sourceId:foreignAgenda,requestId:id(502)})),404],
    [await request(route,'owner',post({...taskLink,sourceId:foreignTask,requestId:id(503)})),404],
    [await request(route,'owner',post(agendaLink,'https://outside.example.invalid')),403],
    [await request(route,'owner',post({...agendaLink,unexpected:true})),400],
    [await request(route,'owner',post({...taskLink,sourceId:'x'.repeat(2200)})),413],
    [await request(route+'?ignored=1'),400],
    [await request(route,'owner',{method:'POST',headers:{Origin:origin,'Content-Type':'text/plain'},body:'{}'}),400],
  ]
  for(const [res,status] of tests){
    expect(res.status).toBe(status)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  }
  await db.exec('RESET ROLE')
  try{await db.query("UPDATE ayn_office.agenda_entries SET visibility='principal',version=2 WHERE workspace_id=$1 AND id=$2",[office,officeAgenda])}
  finally{await db.exec('SET ROLE ayn_staging_iam_agenda')}
  expect((await page('owner')).links).toMatchObject([{id:paTask}])
  expect((await request(route,'owner',post(agendaLink))).status).toBe(404)
})
