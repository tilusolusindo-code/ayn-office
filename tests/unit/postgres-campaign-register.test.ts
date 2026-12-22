import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll,beforeAll,expect,it } from 'vitest'
import { hashToken } from '../../apps/api/src/access/repository'
import { postgresCampaignRegister } from '../../apps/api/src/campaign/postgres-campaign-register'
import { scopePostgres } from '../../apps/api/src/postgres/request-scope'

const migrations=['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role',
  '0022_staging_request_scope','0038_campaign_register_runtime']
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
},20_000)
afterAll(async()=>{await db?.close()})

it('starts empty, creates only under workspace owner and enforces exact event/tenant/session at runtime',async()=>{
  expect(await repo('owner').page(office,campaign,range)).toEqual({status:'not_found'})
  const input={id:campaign,eventId:event,name:'Campaign demo'}
  expect(await repo('pa').create(office,input)).toBe('not_found')
  expect(await repo('owner').create(office,{...input,eventId:'unavailable-event'})).toBe('not_found')
  expect(await repo('owner').create(office,input)).toBe('recorded')
  expect(await repo('owner').create(office,input)).toBe('replayed')
  expect(await repo('owner').create(office,{...input,name:'No implicit rename'})).toBe('conflict')
  expect(await repo('other').create(outside,input)).toBe('recorded')
  for(const a of [repo('wrong'),repo('revoked'),repo('other'),repo('lead','owner-mandate'),repo('owner','owner-mandate',cookie('pa'))]){
    expect(await a.page(office,campaign,range)).toEqual({status:'not_found'})
    expect(await a.command(office,campaign,draft)).toEqual({status:'not_found',version:null})
  }
  expect(await repo('lead').page(office,campaign,range)).toMatchObject({status:'ok',page:{entries:[],next:null}})
})

it('atomically appends plan completion with stable retry/actor isolation and no cancelling a finalized plan',async()=>{
  expect(await repo('lead').command(office,campaign,draft)).toEqual({status:'recorded',version:1})
  expect(await repo('lead').command(office,campaign,draft)).toEqual({status:'replayed',version:1})
  expect(await repo('owner').command(office,campaign,draft)).toEqual({status:'conflict',version:null})
  expect(await repo('lead').command(office,campaign,{...draft,title:'Other payload'})).toEqual({status:'conflict',version:null})
  expect(await repo('lead').command(office,campaign,command)).toEqual({status:'recorded',version:2})
  expect(await repo('lead').command(office,campaign,command)).toEqual({status:'replayed',version:2})
  expect(await repo('pa').command(office,campaign,{entryId:draft.entryId,requestId:id(6),action:'cancel',expectedVersion:1}))
    .toEqual({status:'conflict',version:null})
  expect(await repo('owner').page(office,campaign,{...range,status:'completed'})).toMatchObject({status:'ok',page:{entries:[{
    id:draft.entryId,version:2,status:'completed',actual:{occurredAt:command.occurredAt,evidenceCode:command.evidenceCode},
  }]}})
  expect(await repo('other').page(outside,campaign,range)).toMatchObject({status:'ok',page:{entries:[]}})
})

it('pages a stable half-open WIB cohort, and only command functions can change source history',async()=>{
  const owner=repo('owner')
  for(let n=0;n<21;n++)expect(await owner.command(office,campaign,{...draft,entryId:id(100+n),requestId:id(200+n)}))
    .toEqual({status:'recorded',version:1})
  for(const [n,startsAt,endsAt] of [[400,'2026-01-02T16:59:59.999Z','2026-01-02T18:00:00.000Z'],
    [401,'2026-01-03T17:00:00.000Z','2026-01-03T18:00:00.000Z']] as const)
    expect(await owner.command(office,campaign,{...draft,entryId:id(n),requestId:id(n+10),startsAt,endsAt}))
      .toEqual({status:'recorded',version:1})
  const cancelled={action:'cancel',entryId:id(100),requestId:id(305),expectedVersion:1}
  expect(await owner.command(office,campaign,cancelled)).toEqual({status:'recorded',version:2})
  expect(await owner.command(office,campaign,{...command,entryId:id(100),requestId:id(307)})).toEqual({status:'conflict',version:null})
  const first=await owner.page(office,campaign,range)
  expect(first.status).toBe('ok')
  if(first.status!=='ok'||!first.page.next)throw new Error('Expected cursor')
  expect(first.page.entries).toHaveLength(20)
  const second=await owner.page(office,campaign,{...range,...first.page.next})
  expect(second).toMatchObject({status:'ok',page:{entries:[{id:id(119)},{id:id(120)}],next:null}})
  const dbScope=scoped('owner')
  await expect(dbScope.query('UPDATE ayn_office.campaign_register_plans SET title=$1',['No mutation']))
    .rejects.toMatchObject({code:'42501'})
  await expect(dbScope.query('DELETE FROM ayn_office.campaign_register_audit')).rejects.toMatchObject({code:'42501'})
  await expect(dbScope.query('SELECT actor_subject FROM ayn_office.campaign_register_audit')).rejects.toMatchObject({code:'42501'})
  const audit=(await dbScope.query('SELECT action,version FROM ayn_office.campaign_register_audit WHERE entry_id=$1 ORDER BY version',[id(100)])).rows
  expect(audit).toEqual([{action:'create',version:1},{action:'cancel',version:2}])
})
