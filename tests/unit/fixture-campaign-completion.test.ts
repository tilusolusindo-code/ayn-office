import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll,beforeAll,expect,it } from 'vitest'
import { hashToken } from '../../apps/api/src/access/repository'
import { completeFixtureCampaignEntry } from '../../apps/api/src/campaign/fixture-completion'

let db: PGlite
const expiresAt = Math.floor(Date.now()/1000)+3600
const people = { owner: '1', assistant: '2', lead: '3', cross: '4', revoked: '5', other: '6' } as const
type Person = keyof typeof people
const origin = '2020-12-01T00:00:00.000Z'
const campaignId = 'fixture-campaign'
const input = (entryId = 'fixture-planned', requestId = 'fixture-request-1') => ({
  entryId, requestId, occurredAt: origin, expectedVersion: 1, nonPersonalEvidenceRef: 'fixture-proof',
})
const subject = (who: Person) => 'fixture-' + who
const email = (who: Person) => who + '@example.invalid'
async function run(who: Person, body: unknown, {
  mandateId = 'fixture-' + who + '-mandate', session = who, campaign = campaignId,
}: {mandateId?: string; session?: Person; campaign?: string} = {}) {
  return completeFixtureCampaignEntry(db, { mandateId, campaignId: campaign,
    identity: { subject: subject(who), email: email(who), expiresAt }, idHash: await hashToken(people[session].repeat(64)),
  }, body)
}
beforeAll(async () => {
  db = new PGlite()
  for (const name of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role'])
    await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql', import.meta.url),'utf8'))
  for (const name of ['campaign-register','campaign-completion'])
    await db.exec(await readFile(new URL('../fixtures/'+name+'.sql', import.meta.url),'utf8'))
  await db.exec(`
    INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Simulated'),('fixture-other','Separate');
    INSERT INTO ayn_office.access_events VALUES
      ('fixture-office','fixture-event','Event one'),('fixture-office','fixture-cross-event','Different event'),('fixture-other','fixture-event','Separated event');
    INSERT INTO ayn_campaign_fixture.campaigns VALUES
      ('fixture-office','fixture-campaign','fixture-event'),('fixture-other','fixture-other-campaign','fixture-event');
  `)
  for (const who of Object.keys(people) as Person[]) {
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)', [subject(who),email(who)])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at,revoked_at) VALUES ($1,$2,1,$3,$4)',
      [await hashToken(people[who].repeat(64)),subject(who),expiresAt,who==='revoked'?2:null])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
    ('fixture-owner-mandate','fixture-owner','fixture-office',NULL,'owner',NULL,1,$1),
    ('fixture-assistant-mandate','fixture-assistant','fixture-office',NULL,'assistant','fixture-owner-mandate',1,$1),
    ('fixture-lead-mandate','fixture-lead','fixture-office','fixture-event','event_lead','fixture-assistant-mandate',1,$1),
    ('fixture-cross-mandate','fixture-cross','fixture-office','fixture-cross-event','event_lead','fixture-assistant-mandate',1,$1),
    ('fixture-other-mandate','fixture-other','fixture-other',NULL,'owner',NULL,1,$1),
    ('fixture-revoked-mandate','fixture-revoked','fixture-office',NULL,'owner',NULL,1,$1)
  `,[expiresAt])
  for (const [id,status] of [['planned','planned'],['second','planned'],['cancelled','cancelled'],['done','completed'],['race','planned']]) {
    const at = Date.parse(origin)
    await db.query(`INSERT INTO ayn_campaign_fixture.entries VALUES
      ('fixture-office','fixture-campaign',$1,'Simulated','visit',$2,$3,$4,$5,NULL,1)
    `,['fixture-'+id,status,at,at+1,status==='completed'?at:null])
  }
  await db.exec('SET ROLE ayn_staging_iam_agenda')
},20000)
afterAll(async () => { await db?.close() })

it('denies the other event/workspace, borrowed or revoked session, borrowed mandate and nonexistent entry',async()=>{
  const b = input()
  for (const denied of [
    await run('cross',b),
    await run('other',b),
    await run('revoked',b),
    await run('owner',b,{session:'assistant'}),
    await run('assistant',b,{mandateId:'fixture-owner-mandate'}),
    await run('owner',{...b,entryId:'fixture-unknown'}),
    await run('owner',b,{campaign:'fixture-other-campaign'}),
  ]) expect(denied).toEqual({status:'not_found'})
  expect((await db.query('SELECT count(*)::int AS n FROM ayn_campaign_fixture.completions')).rows).toEqual([{n:0}])
})

it('rejects invalid transitions, wrong versions, future completions and nonfixture proof',async()=>{
  for (const b of [input('fixture-cancelled'),input('fixture-done'),{...input(),expectedVersion:2}])
    expect(await run('owner',b)).toEqual({status:'conflict'})
  for (const b of [
    {...input(),occurredAt:new Date(Date.now()+86_400_000).toISOString()},
    {...input(),nonPersonalEvidenceRef:'https://example.invalid/file'},
    {...input(),recipient:'fixture-extra'},
  ]) expect(await run('owner',b)).toEqual({status:'invalid_request'})
  expect((await db.query('SELECT count(*)::int AS n FROM ayn_campaign_fixture.completions')).rows).toEqual([{n:0}])
})

it('appends one audited completion, replays exact requests and rejects conflicts',async()=>{
  const b = input()
  const first = await run('lead',b)
  expect(first).toMatchObject({status:'recorded',entryId:b.entryId,version:2,occurredAt:origin,nonPersonalEvidenceRef:'fixture-proof'})
  expect(await run('lead',b)).toEqual({...first,status:'replayed'})
  for (const conflicting of [
    await run('lead',{...b,nonPersonalEvidenceRef:null}),
    await run('lead',{...b,requestId:'fixture-request-another'}),
    await run('lead',{...b,entryId:'fixture-second'}),
    await run('owner',b),
  ]) expect(conflicting).toEqual({status:'conflict'})
  const audit = await db.query('SELECT actor_subject,actor_mandate_id,request_id,planned_version FROM ayn_campaign_fixture.completions')
  expect(audit.rows).toEqual([{
    actor_subject:'fixture-lead',actor_mandate_id:'fixture-lead-mandate',request_id:b.requestId,planned_version:1,
  }])
  expect((await db.query("SELECT status,version,occurred_ms FROM ayn_campaign_fixture.entries WHERE id='fixture-planned'"))
    .rows).toEqual([{status:'planned',version:1,occurred_ms:null}])
  await expect(db.query("UPDATE ayn_campaign_fixture.completions SET planned_version=9")).rejects.toMatchObject({code:'42501'})
})

it('collapses parallel retries to one audit event without requiring evidence content',async()=>{
  const b={ ...input('fixture-race','fixture-retry-race'),nonPersonalEvidenceRef:null }
  const statuses=(await Promise.all([run('assistant',b),run('assistant',b)])).map(x=>x.status).sort()
  expect(statuses).toEqual(['recorded','replayed'])
  expect((await db.query("SELECT count(*)::int AS n FROM ayn_campaign_fixture.completions WHERE entry_id='fixture-race'")).rows)
    .toEqual([{n:1}])
})
