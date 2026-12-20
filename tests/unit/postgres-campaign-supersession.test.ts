import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll,beforeAll,expect,it } from 'vitest'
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
const command={
  action:'complete',entryId:draft.entryId,requestId:id(5),expectedVersion:1,
  occurredAt:'2026-01-03T10:00:00.000Z',evidenceCode:'minutes_verified',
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
},20_000)
afterAll(async()=>{await db?.close()})

const amendment={successorId:id(50),requestId:id(51),expectedVersion:1,reasonCode:'schedule_changed',
  kind:'visit',title:'Rencana pengganti',startsAt:'2026-01-03T01:00:00.000Z',endsAt:'2026-01-03T02:00:00.000Z'}
const successors=(person:Person)=>postgresCampaignSupersession(scoped(person))
const replace=(person:Person,original:string,input:unknown)=>successors(person).supersede(office,campaign,original,input)

it('supersedes an open plan with checked actor/version/replay and retains both immutable records',async()=>{
  expect(await repo('owner').command(office,campaign,draft)).toMatchObject({status:'recorded'})
  expect(await replace('lead',draft.entryId,amendment)).toBe('recorded')
  expect(await replace('lead',draft.entryId,amendment)).toBe('replayed')
  expect(await replace('owner',draft.entryId,amendment)).toBe('conflict')
  expect(await replace('lead',draft.entryId,{...amendment,title:'Different replay'})).toBe('conflict')
  expect(await replace('lead',draft.entryId,{...amendment,successorId:id(53),requestId:id(54)})).toBe('conflict')
  const initial=await successors('owner').successor(office,campaign,draft.entryId)
  expect(initial).toMatchObject({status:'ok',result:{
    originalEntryId:draft.entryId,successor:{id:amendment.successorId,reasonCode:'schedule_changed'},
  }})
  expect(await successors('wrong').successor(office,campaign,draft.entryId)).toEqual({status:'not_found'})
  const register=await repo('owner').page(office,campaign,range)
  expect(register).toMatchObject({status:'ok',page:{entries:[
    {id:draft.entryId,title:draft.title,startsAt:draft.startsAt,endsAt:draft.endsAt,status:'cancelled',version:2},
    {id:amendment.successorId,title:amendment.title,startsAt:amendment.startsAt,endsAt:amendment.endsAt,status:'planned',version:1},
  ]}})
  const history=await scoped('owner').query('SELECT action,version FROM ayn_office.campaign_register_audit WHERE entry_id=$1 ORDER BY version',[draft.entryId])
  expect(history.rows).toEqual([{action:'create',version:1},{action:'cancel',version:2}])
  await expect(scoped('owner').query('DELETE FROM ayn_office.campaign_register_supersessions')).rejects.toMatchObject({code:'42501'})
  await expect(scoped('owner').query('SELECT actor_subject FROM ayn_office.campaign_register_supersessions')).rejects.toMatchObject({code:'42501'})
})

it('rejects closed, invalid, wrong-role, duplicate successor or conflicting request without writing',async()=>{
  const done=id(60),cancelled=id(61),stillOpen=id(62)
  for(const [i,entryId] of [done,cancelled,stillOpen].entries())
    expect(await repo('owner').command(office,campaign,{...draft,entryId,requestId:id(63+i)})).toMatchObject({status:'recorded'})
  expect(await repo('lead').command(office,campaign,{...command,entryId:done,requestId:id(70)})).toMatchObject({status:'recorded'})
  expect(await repo('owner').command(office,campaign,{action:'cancel',entryId:cancelled,requestId:id(71),expectedVersion:1}))
    .toMatchObject({status:'recorded'})
  for(const original of [done,cancelled])
    expect(await replace('lead',original,{...amendment,requestId:id(72),successorId:id(73)})).toBe('conflict')
  expect(await replace('wrong',stillOpen,{...amendment,requestId:id(72),successorId:id(73)})).toBe('not_found')
  expect(await replace('revoked',stillOpen,{...amendment,requestId:id(72),successorId:id(73)})).toBe('not_found')
  expect(await replace('lead',stillOpen,{...amendment,requestId:id(72),successorId:done})).toBe('conflict')
  expect(await replace('lead',stillOpen,{...amendment,requestId:id(70),successorId:id(73)})).toBe('conflict')
  expect(await replace('owner',stillOpen,{...amendment,requestId:id(72),successorId:stillOpen})).toBe('invalid_request')
  expect(await replace('owner',stillOpen,{...amendment,requestId:id(72),successorId:id(73),expectedVersion:2})).toBe('invalid_request')
  expect(await successors('lead').successor(office,campaign,stillOpen)).toMatchObject({status:'ok',result:{successor:null}})
  const current=await repo('owner').page(office,campaign,{...range,status:'planned'})
  expect(current).toMatchObject({status:'ok',page:{entries:expect.arrayContaining([{id:stillOpen,version:1,status:'planned',
    title:draft.title,kind:'visit',startsAt:draft.startsAt,endsAt:draft.endsAt,actual:null}])}})
})

it('rolls back the first terminal command when a late successor integrity constraint rejects the write',async()=>{
  const original=id(76),next=id(77)
  await db.exec('RESET ROLE')
  try{await db.exec("ALTER TABLE ayn_office.campaign_register_plans ADD CONSTRAINT synthetic_fail_closed CHECK (title<>'Fixture late rejection')")}
  finally{await db.exec('SET ROLE ayn_staging_iam_agenda')}
  expect(await repo('owner').command(office,campaign,{...draft,entryId:original,requestId:id(78)})).toMatchObject({status:'recorded'})
  await expect(replace('lead',original,{...amendment,requestId:id(79),successorId:next,title:'Fixture late rejection'}))
    .rejects.toMatchObject({code:'23514'})
  expect(await successors('owner').successor(office,campaign,original)).toMatchObject({status:'ok',result:{successor:null}})
  expect(await successors('owner').successor(office,campaign,next)).toEqual({status:'not_found'})
  const history=await scoped('owner').query('SELECT action,version FROM ayn_office.campaign_register_audit WHERE entry_id=$1 ORDER BY version',[original])
  expect(history.rows).toEqual([{action:'create',version:1}])
})
