import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll,beforeAll,expect,it } from 'vitest'
import { sessionCookie } from '../../apps/api/src/access/auth'
import { hashToken } from '../../apps/api/src/access/repository'
import { campaignRuntimeAreaCoverageRoutes } from '../../apps/api/src/campaign/campaign-area-coverage-runtime-routes'
import { postgresCampaignRegister } from '../../apps/api/src/campaign/postgres-campaign-register'
import { postgresCampaignSourceLinks } from '../../apps/api/src/campaign/postgres-campaign-source-links'
import { scopePostgres } from '../../apps/api/src/postgres/request-scope'
import { runtimeCampaignAreaCoverage } from '../../packages/contracts/src/campaign-area-coverage'

const migrations=[
  '0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda','0009_staging_iam_agenda_role',
  '0011_staging_delegation_role','0012_team_task_attachments','0013_staging_attachments_role','0014_team_core',
  '0016_team_collaboration','0022_staging_request_scope','0025_staging_team_scoped','0037_agenda_catalog_location',
  '0038_campaign_register_runtime','0040_gis_catalog_activity_counts','0042_campaign_source_links',
]
const people={owner:'1',assistant:'2',lead:'3',wrong:'4',other:'5'} as const
type Person=keyof typeof people
const token=(person:Person)=>people[person].repeat(64)
const expiry=Math.floor(Date.now()/1000)+3600
const identity=(p:Person)=>({subject:p,email:p+'@example.invalid',expiresAt:expiry})
const office='workspace-demo',other='workspace-other',mainEvent='event-main'
const id=(n:number)=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(n).padStart(12,'0')
const campaign=id(1),entry=id(2),agenda=id(3)
const origin='https://campaign-area.example.invalid'
const period='?from=2026-01-03&toExclusive=2026-01-04'
const endpoint=(mandate:string,workspace=office,campaignId=campaign)=>
  '/api/v1/workspaces/'+workspace+'/mandates/'+mandate+'/campaigns/'+campaignId+'/area-coverage'
let db:PGlite
const scope=()=>scopePostgres(db,'owner',token('owner'),'owner-mandate')

beforeAll(async()=>{
  db=new PGlite()
  for(const migration of migrations)await db.exec(await readFile(new URL('../../database/postgres/'+migration+'.sql',import.meta.url),'utf8'))
  await db.query('INSERT INTO ayn_office.workspaces VALUES($1,$1),($2,$2)',[office,other])
  await db.query('INSERT INTO ayn_office.access_events VALUES($1,$2,$2),($1,$3,$3)',[office,mainEvent,'event-else'])
  for(const p of Object.keys(people) as Person[]){
    await db.query('INSERT INTO ayn_office.identities VALUES($1,$2,1)',[p,identity(p).email])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)',[await hashToken(token(p)),p,expiry])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
    ('owner-mandate','owner',$1,NULL,'owner',NULL,1,$5),
    ('assistant-mandate','assistant',$1,NULL,'assistant','owner-mandate',1,$5),
    ('lead-mandate','lead',$1,$3,'event_lead','assistant-mandate',1,$5),
    ('wrong-mandate','wrong',$1,$4,'event_lead','assistant-mandate',1,$5),
    ('other-mandate','other',$2,NULL,'owner',NULL,1,$5)`,[office,other,mainEvent,'event-else',expiry])
  await db.query(`INSERT INTO ayn_office.agenda_entries
    (workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by,synthetic_location_id)
    VALUES($1,$2,'owner','office','Synthetic','Not inferred','Never published',1,2,'scheduled',1,1,1,'owner','arena-utara')`,[office,agenda])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  const register=postgresCampaignRegister(scope())
  expect(await register.create(office,{id:campaign,eventId:mainEvent,name:'Synthetic campaign'})).toBe('recorded')
  expect(await register.command(office,campaign,{action:'create',entryId:entry,requestId:id(10),expectedVersion:0,
    kind:'activity',title:'Synthetic plan',startsAt:'2026-01-02T17:00:00.000Z',endsAt:'2026-01-02T18:00:00.000Z'}))
    .toMatchObject({status:'recorded'})
  expect(await register.command(office,campaign,{action:'complete',entryId:entry,requestId:id(11),expectedVersion:1,
    occurredAt:'2026-01-04T03:00:00.000Z',evidenceCode:null})).toMatchObject({status:'recorded'})
  expect(await postgresCampaignSourceLinks(scope()).attach(office,campaign,entry,{kind:'agenda',sourceId:agenda,requestId:id(12)}))
    .toBe('recorded')
},20_000)
afterAll(async()=>{await db?.close()})

function request(path:string,actor:Person|null='owner',options:{
  mode?:'development'|'production';gate?:'off'|'default';session?:Person;unavailable?:boolean;method?:string
}={}){
  const headers=new Headers(),session=options.session??actor
  if(actor)headers.set('Cf-Access-Jwt-Assertion',actor)
  if(session)headers.set('Cookie',sessionCookie+'='+token(session))
  const app=campaignRuntimeAreaCoverageRoutes(async subject=>subject&&Object.hasOwn(people,subject)
    ?identity(subject as Person):undefined,
  ()=>{
    if(options.unavailable)throw new Error('Database private debug error')
    return db
  },options.gate==='default'?undefined:()=>options.gate!=='off')
  return app.fetch(new Request(origin+path,{headers,method:options.method??'GET'}),{APP_MODE:options.mode??'development'})
}

it('reads native authorized synthetic area counts and masks area cells for event-scoped readers',async()=>{
  const read=await request(endpoint('owner-mandate')+period+'&kind=activity')
  expect(read.status).toBe(200)
  expect(read.headers.get('Cache-Control')).toBe('no-store')
  const data=runtimeCampaignAreaCoverage.parse(await read.json())
  expect(data).toMatchObject({metric:'current_linked_campaign_activity',locationCatalog:'synthetic',
    state:'current_links_complete',completedEntries:1,cells:[{area:'north',count:1},{area:'south',count:0}]})
  expect(JSON.stringify(data)).not.toContain(agenda)
  expect(JSON.stringify(data)).not.toContain('Never published')
  const restricted=await request(endpoint('lead-mandate')+period,'lead')
  expect(restricted.status).toBe(200)
  expect(runtimeCampaignAreaCoverage.parse(await restricted.json())).toMatchObject({
    state:'location_scope_unavailable',cells:null,attributedEntries:null,
  })
})

it('fails closed before repository access when feature is off or request is not a verified staging read',async()=>{
  const path=endpoint('owner-mandate')+period
  for(const options of [{gate:'default'},{gate:'off'},{mode:'production'}] as const){
    const result=await request(path,'owner',{...options,unavailable:true})
    expect(result.status).toBe(404)
    expect(result.headers.get('Cache-Control')).toBe('no-store')
  }
  const cases:[Response,number][]=[
    [await request(path,null,{unavailable:true}),401],
    [await request(path,'owner',{session:'assistant'}),404],
    [await request(path,'assistant'),404],
    [await request(endpoint('wrong-mandate')+period,'wrong'),404],
    [await request(endpoint('other-mandate')+period,'other'),404],
    [await request(endpoint('owner-mandate',other)+period),404],
    [await request(path+'&from=2026-01-04'),400],
    [await request(path+'&context=unknown'),400],
    [await request(path,'owner',{method:'POST',unavailable:true}),404],
    [await request(path,'owner',{unavailable:true}),503],
  ]
  for(const [result,status] of cases){
    expect(result.status).toBe(status)
    expect(result.headers.get('Cache-Control')).toBe('no-store')
    expect(await result.json()).not.toHaveProperty('cells')
  }
})
