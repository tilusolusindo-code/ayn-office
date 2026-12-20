import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { campaignFixtureEntryLinksPath, campaignFixtureEntryLinksResponse } from '../../packages/contracts/src/campaign-entry-links'
import { sessionCookie } from '../../apps/api/src/access/auth'
import { hashToken } from '../../apps/api/src/access/repository'
import { campaignEntryLinksFixtureRoutes } from '../../apps/api/src/campaign/fixture-entry-link-routes'
import { scopePostgres } from '../../apps/api/src/postgres/request-scope'

const migrations=[
  '0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda','0009_staging_iam_agenda_role',
  '0011_staging_delegation_role','0012_team_task_attachments','0013_staging_attachments_role','0014_team_core',
  '0016_team_collaboration','0022_staging_request_scope','0025_staging_team_scoped',
]
const office='fixture-office', other='fixture-other'
const campaign='fixture-campaign', event='fixture-event', outside='fixture-event-outside'
const linked='fixture-linked', leadLinked='fixture-lead-link', privateEntry='fixture-private-association'
const wrongWorkspaceTask='fixture-other-association'
const p={owner:'1',pa:'2',lead:'3',other:'4',wrong:'5',revoked:'6'} as const
type Person=keyof typeof p
const cookie=(who:Person)=>p[who].repeat(64)
const mandate=(who:Person)=>'fixture-'+who+'-mandate'
const expiresAt=Math.floor(Date.now()/1000)+3600
const agendaId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
const principalAgenda='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'
const paTask='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'
const eventTask='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'
const foreignTask='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3'
const siblingTask='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4'
const title='Do not export synthetic title or notes'
const localOrigin='https://campaign.example.invalid'
let db:PGlite

beforeAll(async()=>{
  db=new PGlite()
  for(const m of migrations)await db.exec(await readFile(new URL('../../database/postgres/'+m+'.sql',import.meta.url),'utf8'))
  for(const m of ['campaign-register','campaign-entry-links'])
    await db.exec(await readFile(new URL('../fixtures/'+m+'.sql',import.meta.url),'utf8'))
  await db.query(`INSERT INTO ayn_office.workspaces VALUES ($1,'Inside'),($2,'Outside')`,[office,other])
  await db.query(`INSERT INTO ayn_office.access_events VALUES ($1,$2,'Main'),($1,$3,'Sibling'),($4,$2,'Foreign')`,
    [office,event,outside,other])
  await db.query(`INSERT INTO ayn_campaign_fixture.campaigns VALUES ($1,$2,$3),($4,$2,$3)`,[office,campaign,event,other])
  for(const who of Object.keys(p) as Person[]){
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[who,who+'@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions VALUES ($1,$2,1,$3,$4)',
      [await hashToken(cookie(who)),who,expiresAt,who==='revoked'?2:null])
  }
  await db.query(`
    INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
      ('fixture-owner-mandate','owner',$1,NULL,'owner',NULL,1,$5),
      ('fixture-pa-mandate','pa',$1,NULL,'assistant','fixture-owner-mandate',1,$5),
      ('fixture-lead-mandate','lead',$1,$2,'event_lead','fixture-pa-mandate',1,$5),
      ('fixture-wrong-mandate','wrong',$1,$3,'event_lead','fixture-pa-mandate',1,$5),
      ('fixture-other-mandate','other',$4,NULL,'owner',NULL,1,$5),
      ('fixture-revoked-mandate','revoked',$1,NULL,'owner',NULL,1,$5)
  `,[office,event,outside,other,expiresAt])
  for(const [w,id] of [[office,linked],[office,leadLinked],[office,privateEntry],[office,wrongWorkspaceTask],
    [office,'fixture-sibling-task'],[other,linked]] as const){
    await db.query(`INSERT INTO ayn_campaign_fixture.entries VALUES ($1,$2,$3,'Synthetic','visit','planned',1,2,NULL,NULL,1)`,
      [w,campaign,id])
  }
  for(const [id,visibility] of [[agendaId,'office'],[principalAgenda,'principal']] as const)
    await db.query(`INSERT INTO ayn_office.agenda_entries
      (workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by)
      VALUES ($1,$2,'owner',$3,$4,'location',$4,1,2,'scheduled',1,1,1,'owner')`,[office,id,visibility,title])
  for(const [id,assignee,creator] of [[paTask,'pa','owner'],[eventTask,'lead','pa'],[foreignTask,'other','other'],
    [siblingTask,'wrong','pa']] as const)
    await db.query(`INSERT INTO ayn_office.team_tasks
      (id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,title,description,due_at,created_at)
      VALUES ($1,$2,$3,$3,$4,$4,$5,1)`,[id,mandate(assignee),mandate(creator),title,expiresAt-10])
  for(const [id,kind,target,sourceRef] of [
    [linked,'agenda',agendaId,'fixture-explicit-agenda'],
    [linked,'task',paTask,'fixture-explicit-task'],
    [leadLinked,'task',eventTask,'fixture-explicit-event-task'],
    [privateEntry,'agenda',principalAgenda,'fixture-never-export-principal'],
    [wrongWorkspaceTask,'task',foreignTask,'fixture-never-export-foreign'],
    ['fixture-sibling-task','task',siblingTask,'fixture-never-export-sibling'],
  ] as const) await db.query(`INSERT INTO ayn_campaign_fixture.entry_source_links
    (workspace_id,campaign_id,entry_id,kind,agenda_id,task_id,source_ref)
    VALUES ($1,$2,$3,$4,$5,$6,$7)`,[office,campaign,id,kind,kind==='agenda'?target:null,kind==='task'?target:null,sourceRef])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
},20_000)
afterAll(async()=>{await db?.close()})

async function fetchLinks(who:Person|null, entry=linked, selected:string=who?mandate(who):mandate('owner'),
  mode='development', token=who?cookie(who):null, suffix='') {
  const router=campaignEntryLinksFixtureRoutes(async subject=>subject&&Object.hasOwn(p,subject)
    ?{subject,email:subject+'@example.invalid',expiresAt}:undefined,db)
  const headers=new Headers()
  if(who)headers.set('Cf-Access-Jwt-Assertion',who)
  if(token)headers.set('Cookie',sessionCookie+'='+token)
  return router.fetch(new Request(localOrigin+campaignFixtureEntryLinksPath(selected,campaign,entry)+suffix,{headers}),{APP_MODE:mode})
}
async function links(who:Person,entry=linked){
  const res=await fetchLinks(who,entry)
  expect(res.status).toBe(200)
  expect(res.headers.get('Cache-Control')).toBe('no-store')
  const data:unknown=await res.json()
  expect(JSON.stringify(data)).not.toContain(title)
  return campaignFixtureEntryLinksResponse.parse(data).links
}

it('returns only exact links whose current campaign and independent source ACL both match',async()=>{
  expect(await links('owner')).toEqual([
    {kind:'agenda',id:agendaId,provenance:'explicit_fixture_association',sourceRef:'fixture-explicit-agenda',associationVersion:1},
    {kind:'task',id:paTask,provenance:'explicit_fixture_association',sourceRef:'fixture-explicit-task',associationVersion:1},
  ])
  expect(await links('pa')).toHaveLength(2)
  expect(await links('lead')).toEqual([])
  expect(await links('owner',leadLinked)).toEqual([])
  expect(await links('lead',leadLinked)).toMatchObject([{kind:'task',id:eventTask}])
  expect(await links('pa',leadLinked)).toMatchObject([{kind:'task',id:eventTask}])
})

it('omits private or wrong-workspace/event associations and hides them at table RLS as well',async()=>{
  for(const [who,entry] of [['owner',privateEntry],['pa',privateEntry],['owner',wrongWorkspaceTask],
    ['pa','fixture-sibling-task'],['other',linked]] as const)expect(await links(who,entry)).toEqual([])
  const ownerScope=scopePostgres(db,'owner',cookie('owner'),mandate('owner'))
  const { rows }=await ownerScope.query<{source_ref:string}>('SELECT source_ref FROM ayn_campaign_fixture.entry_source_links ORDER BY kind')
  expect(rows).toEqual([{source_ref:'fixture-explicit-agenda'},{source_ref:'fixture-explicit-task'}])
  await expect(ownerScope.query('DELETE FROM ayn_campaign_fixture.entry_source_links')).rejects.toMatchObject({code:'42501'})
})

it('returns no source IDs for lost access, invalid session, unknown entry or nondevelopment',async()=>{
  for(const response of [
    await fetchLinks('wrong'),await fetchLinks('revoked'),await fetchLinks('lead',linked,mandate('owner')),
    await fetchLinks('lead',linked,mandate('lead'),'development',cookie('owner')),
    await fetchLinks('owner','fixture-unknown'),await fetchLinks('owner',linked,mandate('owner'),'production'),
  ]) {
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({error:{code:'not_found'}})
  }
  expect((await fetchLinks(null)).status).toBe(401)
  expect((await fetchLinks('owner',linked,mandate('owner'),'development',cookie('owner'),'?debug=1')).status).toBe(400)
})
