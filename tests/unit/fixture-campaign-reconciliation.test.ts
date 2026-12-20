import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { reconcileFixtureCampaign } from '../../apps/api/src/campaign/fixture-reconciliation'

let db: PGlite
const plan = { from: '2026-01-03', toExclusive: '2026-01-04' }
const plannedAt = '2026-01-02T17:00:00.000Z'
const completedAt = '2026-01-04T18:00:00.000Z'
const expiresAt = Math.floor(Date.now() / 1000) + 3600
const people = { owner: '1', lead: '2', unrelated: '3', other: '4', revoked: '5', assistant: '6' } as const
type Person = keyof typeof people
const subject = (who: Person) => 'fixture-' + who
const email = (who: Person) => who + '@example.invalid'
function read(who: Person, input: unknown = plan, mandate = who, session = who, campaign = 'fixture-campaign') {
  return reconcileFixtureCampaign(db, {
    identity: { subject: subject(who), email: email(who), expiresAt },
    idHash: people[session].repeat(64), mandateId: subject(mandate) + '-mandate', campaignId: campaign,
  }, input)
}

beforeAll(async () => {
  db = new PGlite()
  for (const name of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role'])
    await db.exec(await readFile(new URL('../../database/postgres/' + name + '.sql', import.meta.url), 'utf8'))
  for (const name of ['campaign-register','campaign-completion'])
    await db.exec(await readFile(new URL('../fixtures/' + name + '.sql', import.meta.url), 'utf8'))

  await db.exec(`
    INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Simulated'),('fixture-other','Separate');
    INSERT INTO ayn_office.access_events VALUES
      ('fixture-office','fixture-event','Event one'),('fixture-office','fixture-other-event','Separate event'),
      ('fixture-other','fixture-event','Other workspace event');
    INSERT INTO ayn_campaign_fixture.campaigns VALUES
      ('fixture-office','fixture-campaign','fixture-event'),
      ('fixture-office','fixture-sister-campaign','fixture-other-event'),
      ('fixture-other','fixture-other-campaign','fixture-event');
  `)
  for (const who of Object.keys(people) as Person[]) {
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)', [subject(who), email(who)])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at,revoked_at) VALUES ($1,$2,1,$3,$4)',
      [people[who].repeat(64), subject(who), expiresAt, who === 'revoked' ? 2 : null])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
    ('fixture-owner-mandate','fixture-owner','fixture-office',NULL,'owner',NULL,1,$1),
    ('fixture-assistant-mandate','fixture-assistant','fixture-office',NULL,'assistant','fixture-owner-mandate',1,$1),
    ('fixture-lead-mandate','fixture-lead','fixture-office','fixture-event','event_lead','fixture-assistant-mandate',1,$1),
    ('fixture-unrelated-mandate','fixture-unrelated','fixture-office','fixture-other-event','event_lead','fixture-assistant-mandate',1,$1),
    ('fixture-other-mandate','fixture-other','fixture-other',NULL,'owner',NULL,1,$1),
    ('fixture-revoked-mandate','fixture-revoked','fixture-office',NULL,'owner',NULL,1,$1)
  `, [expiresAt])
  const base = Date.parse(plannedAt)
  const actual = Date.parse(completedAt)
  await db.query(`
    INSERT INTO ayn_campaign_fixture.entries
    SELECT 'fixture-office','fixture-campaign','fixture-open-'||n,'Visit','visit','planned',$1::bigint,$1::bigint+1000,NULL,NULL,1
    FROM generate_series(1,21) n
  `, [base])
  await db.query(`
    INSERT INTO ayn_campaign_fixture.entries VALUES
    ('fixture-office','fixture-campaign','fixture-left','Before window','visit','planned',$1::bigint-1,$1::bigint,NULL,NULL,1),
    ('fixture-office','fixture-campaign','fixture-right','Next window','visit','planned',$1::bigint+86400000,$1::bigint+86401000,NULL,NULL,1),
    ('fixture-office','fixture-campaign','fixture-cancelled','Cancelled','activity','cancelled',$1::bigint,$1::bigint+1000,NULL,NULL,1),
    ('fixture-office','fixture-campaign','fixture-completed','Seeded','activity','completed',$1::bigint,$1::bigint+1000,$2,NULL,1),
    ('fixture-office','fixture-campaign','fixture-stale','Stale log','activity','planned',$1::bigint,$1::bigint+1000,NULL,NULL,2),
    ('fixture-office','fixture-sister-campaign','fixture-sister','Private','visit','planned',$1::bigint,$1::bigint+1000,NULL,NULL,1),
    ('fixture-other','fixture-other-campaign','fixture-private','Private','visit','planned',$1::bigint,$1::bigint+1000,NULL,NULL,1)
  `, [base, actual])
  await db.query(`
    INSERT INTO ayn_campaign_fixture.completions VALUES
    ('fixture-office','fixture-campaign','fixture-open-1','fixture-request-one','fixture-lead-mandate','fixture-lead',1,$1::bigint,$1::bigint+1000,'fixture-proof'),
    ('fixture-office','fixture-campaign','fixture-stale','fixture-request-stale','fixture-lead-mandate','fixture-lead',1,$1::bigint,$1::bigint+1000,NULL)
  `, [actual])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
}, 20000)
afterAll(async () => { await db?.close() })

it('reconciles the complete planned-start WIB cohort rather than the 20-row page or actual date', async () => {
  const result = await read('owner')
  expect(result).toMatchObject({
    status: 'ok', synthetic: true, timezone: 'Asia/Jakarta', basis: 'planned_start', coverage: 'partial',
    counts: { scheduled: 24, open: 20, completed: 2, cancelled: 1, inconsistent: 1 }, source: null,
  })
  expect(await read('lead', { ...plan, kind: 'visit' })).toMatchObject({
    coverage: 'fixture_cohort', counts: { scheduled: 21, open: 20, completed: 1, cancelled: 0, inconsistent: 0 },
  })
  expect(await read('lead', { from: '2026-01-04', toExclusive: '2026-01-05' })).toMatchObject({
    counts: { scheduled: 1, open: 1, completed: 0, cancelled: 0, inconsistent: 0 },
  })
  expect(await read('lead', { from: '2026-01-05', toExclusive: '2026-01-06' })).toMatchObject({
    status: 'ok', coverage: 'fixture_cohort', counts: { scheduled: 0, open: 0, completed: 0, cancelled: 0, inconsistent: 0 },
  })
})

it('returns only matching scoped drilldown and tags conflicting provenance without disclosing a false actual', async () => {
  expect(await read('lead', { ...plan, entryId: 'fixture-open-1' })).toMatchObject({ source: {
    entryId: 'fixture-open-1', provenance: 'completion_log', state: 'completed', plannedAt, actualAt: completedAt,
  } })
  const stale = await read('owner', { ...plan, entryId: 'fixture-stale' })
  expect(stale).toMatchObject({ source: { state: 'inconsistent', provenance: 'inconsistent', actualAt: null } })
  expect(JSON.stringify(stale)).not.toContain('fixture-lead')
  const stored = await db.query("SELECT status,version,occurred_ms FROM ayn_campaign_fixture.entries WHERE id='fixture-open-1'")
  expect(stored.rows).toEqual([{ status: 'planned', version: 1, occurred_ms: null }])
})

it('does not disclose counts or source on workspace/event/session/entry mismatches', async () => {
  for (const result of [
    await read('unrelated'), await read('other'), await read('revoked'),
    await read('lead', plan, 'owner'), await read('lead', plan, 'lead', 'owner'),
    await read('owner', plan, 'owner', 'owner', 'fixture-other-campaign'),
    await read('lead', plan, 'lead', 'lead', 'fixture-sister-campaign'),
    await read('owner', { ...plan, entryId: 'fixture-sister' }),
    await read('owner', { ...plan, entryId: 'fixture-private' }),
    await read('owner', { ...plan, entryId: 'fixture-left' }),
    await read('owner', { ...plan, kind: 'visit', entryId: 'fixture-completed' }),
  ]) expect(result).toEqual({ status: 'not_found' })
})

it('rejects invalid dates, excessive scope and nonfixture IDs', async () => {
  for (const input of [
    { ...plan, toExclusive: plan.from }, { ...plan, from: '2025-12-20', toExclusive: '2026-04-01' },
    { ...plan, from: '2026-02-30' }, { ...plan, entryId: 'live-123' }, { ...plan, offset: 50 },
  ]) expect(await read('owner', input)).toEqual({ status: 'invalid_request' })
})

