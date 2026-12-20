import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll,beforeAll,expect,it } from 'vitest'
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
const repository=(person:Person,selected=mandate(person),session=token(person))=>
  postgresCampaignSourceLinks(scoped(person,selected,session))
const attach=(person:Person,body:unknown)=>repository(person).attach(office,campaign,entry,body)
const list=(person:Person)=>repository(person).list(office,campaign,entry)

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

it('requires an explicit owner command plus independent source scope and hides protected source lookups',async()=>{
  for(const person of ['pa','lead','wrong','other','revoked'] as const)
    expect(await attach(person,agendaLink)).toBe('not_found')
  for(const [kind,sourceId] of [['agenda',principalAgenda],['agenda',foreignAgenda],['task',leadTask],
    ['task',siblingTask],['task',foreignTask]] as const)
    expect(await attach('owner',{kind,sourceId,requestId:id(403)})).toBe('not_found')
  expect(await attach('owner',{...agendaLink,sourceId:'not-a-uuid'})).toBe('invalid_request')
  expect(await repository('owner','owner-mandate',token('pa')).attach(office,campaign,entry,agendaLink)).toBe('not_found')
  expect(await list('other')).toEqual({status:'not_found'})
  expect(await list('wrong')).toEqual({status:'not_found'})
  expect(await list('owner')).toMatchObject({status:'ok',result:{links:[]}})
})

it('appends exact native pointers with replay and excludes audit identity, source text and direct mutation',async()=>{
  expect(await attach('owner',agendaLink)).toBe('recorded')
  expect(await attach('owner',agendaLink)).toBe('replayed')
  expect(await attach('owner',{...agendaLink,requestId:id(405)})).toBe('conflict')
  expect(await attach('owner',{...taskLink,requestId:agendaLink.requestId})).toBe('conflict')
  expect(await attach('owner',taskLink)).toBe('recorded')
  const output=await list('owner')
  expect(output).toMatchObject({status:'ok',result:{entryId:entry,links:[
    {kind:'agenda',id:officeAgenda,provenance:'explicit_operational_association'},
    {kind:'task',id:paTask,provenance:'explicit_operational_association'},
  ]}})
  expect(JSON.stringify(output)).not.toContain(text)
  expect(JSON.stringify(output)).not.toContain('owner-mandate')
  expect(await list('pa')).toMatchObject({status:'ok',result:{links:[{id:officeAgenda},{id:paTask}]}})
  expect(await list('lead')).toMatchObject({status:'ok',result:{links:[]}})
  await expect(scoped('owner').query('DELETE FROM ayn_office.campaign_register_source_links')).rejects.toMatchObject({code:'42501'})
  await expect(scoped('owner').query('SELECT actor_subject FROM ayn_office.campaign_register_source_links')).rejects.toMatchObject({code:'42501'})
})

it('omits pointers after source privacy or Team transfer changes without erasing provenance',async()=>{
  await db.exec('RESET ROLE')
  try{
    await db.query("UPDATE ayn_office.agenda_entries SET visibility='principal',version=2 WHERE workspace_id=$1 AND id=$2",[office,officeAgenda])
    await db.query(`INSERT INTO ayn_office.team_task_transfers(task_id,version,assignment_generation,actor_mandate_id,
      previous_assignee_id,new_assignee_id,previous_status,previous_due_at,new_due_at,reason,occurred_at)
      VALUES($1,2,2,'pa-mandate','pa-mandate','lead-mandate','assigned',$2,$2,'Fixture transfer',$3)`,
    [paTask,expires-50,expires-100])
    const audit=(await db.query("SELECT actor_subject,source_kind FROM ayn_office.campaign_register_source_links ORDER BY source_kind")).rows
    expect(audit).toEqual([{actor_subject:'owner',source_kind:'agenda'},{actor_subject:'owner',source_kind:'task'}])
  }finally{await db.exec('SET ROLE ayn_staging_iam_agenda')}
  expect(await attach('owner',agendaLink)).toBe('not_found')
  expect(await attach('owner',taskLink)).toBe('not_found')
  expect(await list('owner')).toMatchObject({status:'ok',result:{links:[]}})
  expect(await list('pa')).toMatchObject({status:'ok',result:{links:[{kind:'task',id:paTask}]}})
  expect(await list('lead')).toMatchObject({status:'ok',result:{links:[{kind:'task',id:paTask}]}})
  expect((await scoped('owner').query('SELECT source_kind FROM ayn_office.campaign_register_source_links')).rows).toEqual([])
})
