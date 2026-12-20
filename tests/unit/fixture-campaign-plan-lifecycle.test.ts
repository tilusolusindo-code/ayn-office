import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { completeFixtureCampaignEntry } from '../../apps/api/src/campaign/fixture-completion'
import { changeFixtureCampaignPlan } from '../../apps/api/src/campaign/fixture-plan-lifecycle'
import { reconcileFixtureCampaign } from '../../apps/api/src/campaign/fixture-reconciliation'

const roles = { owner: '1', assistant: '2', lead: '3', wrong: '4', other: '5', revoked: '6' } as const
type Persona = keyof typeof roles
const expiresAt = Math.floor(Date.now() / 1000) + 3600
const subject = (p: Persona) => 'fixture-' + p
const email = (p: Persona) => p + '@example.invalid'
const key = (p: Persona) => roles[p].repeat(64)
const actor = (p: Persona, mandate = p, campaignId = 'fixture-campaign', cookie = p) => ({
  identity: { subject: subject(p), email: email(p), expiresAt }, idHash: key(cookie),
  mandateId: subject(mandate) + '-mandate', campaignId,
})
const draft = {
  action: 'create', requestId: 'fixture-create-1', entryId: 'fixture-created-1', title: ' Synthetic visit ',
  kind: 'visit', startsAt: '2026-01-02T17:00:00.000Z', endsAt: '2026-01-02T18:00:00.000Z',
}
const cancel = {
  action: 'cancel', requestId: 'fixture-cancel-1', entryId: draft.entryId, expectedVersion: 1,
}
let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  for (const name of ['0001_iam_foundation', '0003_iam_lifecycle', '0005_agenda', '0009_staging_iam_agenda_role'])
    await db.exec(await readFile(new URL('../../database/postgres/' + name + '.sql', import.meta.url), 'utf8'))
  for (const name of ['campaign-register', 'campaign-completion', 'campaign-plan-lifecycle'])
    await db.exec(await readFile(new URL('../fixtures/' + name + '.sql', import.meta.url), 'utf8'))
  await db.exec(`
    INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Synthetic'),('fixture-other','Other');
    INSERT INTO ayn_office.access_events VALUES
      ('fixture-office','fixture-event','Campaign event'),('fixture-office','fixture-wrong-event','Other event'),
      ('fixture-other','fixture-event','Other workspace event');
    INSERT INTO ayn_campaign_fixture.campaigns VALUES
      ('fixture-office','fixture-campaign','fixture-event'),
      ('fixture-other','fixture-campaign','fixture-event'),
      ('fixture-office','fixture-sister','fixture-wrong-event');
  `)
  for (const p of Object.keys(roles) as Persona[]) {
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)', [subject(p), email(p)])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at,revoked_at) VALUES ($1,$2,1,$3,$4)',
      [key(p), subject(p), expiresAt, p === 'revoked' ? 2 : null])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
    ('fixture-owner-mandate','fixture-owner','fixture-office',NULL,'owner',NULL,1,$1),
    ('fixture-assistant-mandate','fixture-assistant','fixture-office',NULL,'assistant','fixture-owner-mandate',1,$1),
    ('fixture-lead-mandate','fixture-lead','fixture-office','fixture-event','event_lead','fixture-assistant-mandate',1,$1),
    ('fixture-wrong-mandate','fixture-wrong','fixture-office','fixture-wrong-event','event_lead','fixture-assistant-mandate',1,$1),
    ('fixture-other-mandate','fixture-other','fixture-other',NULL,'owner',NULL,1,$1),
    ('fixture-revoked-mandate','fixture-revoked','fixture-office',NULL,'owner',NULL,1,$1)
  `, [expiresAt])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
}, 20_000)
afterAll(async () => { await db?.close() })

it('creates and cancels a plan in the exact event scope without deleting its original evidence', async () => {
  const first = changeFixtureCampaignPlan(db, actor('lead'), draft)
  const retry = changeFixtureCampaignPlan(db, actor('lead'), draft)
  expect((await Promise.all([first, retry])).map(x => x.status).sort()).toEqual(['recorded','replayed'])
  expect(await changeFixtureCampaignPlan(db, actor('owner'), draft)).toEqual({ status: 'conflict' })
  expect(await changeFixtureCampaignPlan(db, actor('lead'), { ...draft, title: 'Different' })).toEqual({ status: 'conflict' })
  expect(await changeFixtureCampaignPlan(db, actor('lead'), { ...draft, requestId: 'fixture-duplicate-id' })).toEqual({ status: 'conflict' })
  expect(await changeFixtureCampaignPlan(db, actor('lead'), { ...cancel, expectedVersion: 2 })).toEqual({ status: 'conflict' })
  expect(await changeFixtureCampaignPlan(db, actor('lead'), cancel)).toEqual({
    status: 'recorded', action: 'cancel', entryId: draft.entryId, version: 2,
  })
  expect(await changeFixtureCampaignPlan(db, actor('lead'), cancel)).toEqual({
    status: 'replayed', action: 'cancel', entryId: draft.entryId, version: 2,
  })
  expect(await changeFixtureCampaignPlan(db, actor('lead'), draft)).toMatchObject({ status: 'replayed', version: 1 })
  expect(await reconcileFixtureCampaign(db, actor('lead'), { from: '2026-01-03', toExclusive: '2026-01-04', entryId: draft.entryId }))
    .toMatchObject({ counts: { scheduled: 1, completed: 0, open: 0, cancelled: 1, inconsistent: 0 }, source: { state: 'cancelled' } })
  const { rows } = await db.query(`SELECT action,actor_mandate_id,before_plan,after_plan FROM ayn_campaign_fixture.plan_actions
    WHERE entry_id='fixture-created-1' ORDER BY version`)
  expect(rows).toMatchObject([
    { action: 'create', actor_mandate_id: 'fixture-lead-mandate', before_plan: null,
      after_plan: { title: 'Synthetic visit', status: 'planned', version: 1 } },
    { action: 'cancel', actor_mandate_id: 'fixture-lead-mandate', before_plan: { status: 'planned', version: 1 },
      after_plan: { status: 'cancelled', version: 2 } },
  ])
  await expect(db.query('DELETE FROM ayn_campaign_fixture.plan_actions')).rejects.toMatchObject({ code: '42501' })
  await expect(db.query("UPDATE ayn_campaign_fixture.plan_actions SET action='create'")).rejects.toMatchObject({ code: '42501' })
})

it('rejects cross-workspace/event source, wrong session and noncanonical fixture input', async () => {
  for (const a of [actor('wrong'), actor('revoked'), actor('lead', 'owner'), actor('lead', 'lead', 'fixture-campaign', 'owner'), actor('lead', 'lead', 'fixture-sister')]) {
    expect(await changeFixtureCampaignPlan(db, a, draft)).toEqual({ status: 'not_found' })
    expect(await changeFixtureCampaignPlan(db, a, cancel)).toEqual({ status: 'not_found' })
  }
  expect(await changeFixtureCampaignPlan(db, actor('other'), cancel)).toEqual({ status: 'not_found' })
  for (const body of [
    { ...draft, entryId: 'production-visit' }, { ...draft, endsAt: draft.startsAt },
    { ...draft, startsAt: '2026-02-30T17:00:00.000Z' }, { ...draft, unexpected: 'x' },
  ]) expect(await changeFixtureCampaignPlan(db, actor('lead'), body)).toEqual({ status: 'invalid_request' })
})

it('never persists both completion and cancellation, irrespective of order', async () => {
  for (const [suffix, completionFirst] of [['completion-first', true], ['cancel-first', false]] as const) {
    const entryId = 'fixture-' + suffix
    const nextCancel = { ...cancel, entryId, requestId: 'fixture-cancel-' + suffix }
    const complete = () => completeFixtureCampaignEntry(db, actor('lead'), {
      entryId, requestId: 'fixture-done-' + suffix, expectedVersion: 1,
      occurredAt: '2026-01-03T18:00:00.000Z', nonPersonalEvidenceRef: 'fixture-proof',
    })
    expect(await changeFixtureCampaignPlan(db, actor('owner'), { ...draft, entryId, requestId: 'fixture-create-' + suffix }))
      .toMatchObject({ status: 'recorded', version: 1 })
    if (completionFirst) {
      expect(await complete()).toMatchObject({ status: 'recorded' })
      expect(await changeFixtureCampaignPlan(db, actor('lead'), nextCancel)).toEqual({ status: 'conflict' })
    } else {
      expect(await changeFixtureCampaignPlan(db, actor('lead'), nextCancel)).toMatchObject({ status: 'recorded' })
      expect(await complete()).toEqual({ status: 'conflict' })
    }
  }
  const { rows } = await db.query(`SELECT
    count(*) FILTER (WHERE p.entry_id IS NOT NULL AND e.status='cancelled')::int AS contradictory,
    count(*) FILTER (WHERE p.entry_id IS NOT NULL)::int AS completed
    FROM ayn_campaign_fixture.entries e LEFT JOIN ayn_campaign_fixture.completions p
      ON p.workspace_id=e.workspace_id AND p.campaign_id=e.campaign_id AND p.entry_id=e.id`)
  expect(rows).toEqual([{ contradictory: 0, completed: 1 }])
})
