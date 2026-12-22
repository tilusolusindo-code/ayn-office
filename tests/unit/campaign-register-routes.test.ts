import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { campaignEffectiveMandate, campaignEffectiveMandatePath, campaignRegisterPage, campaignRegisterPath } from '../../packages/contracts/src/campaign-register'
import { campaignCompletionPath, campaignCompletionResult, campaignReconciliationPath, campaignReconciliationResult } from '../../packages/contracts/src/campaign-operations'
import { sessionCookie } from '../../apps/api/src/access/auth'
import { hashToken } from '../../apps/api/src/access/repository'
import { campaignOperationsFixtureRoutes, campaignRegisterFixtureRoutes } from '../../apps/api/src/campaign/register-routes'

const expiration = Math.floor(Date.now() / 1000) + 3600
const people = { owner: '1', assistant: '2', lead: '3', wrongEvent: '4', otherWorkspace: '5', revoked: '6', expired: '7' } as const
type Person = keyof typeof people
const token = (p: Person) => people[p].repeat(64)
const campaign = 'fixture-campaign'
const range = 'from=2026-12-01&toExclusive=2027-01-01'
let db: PGlite

function call(path: string, who: Person | null = 'owner', cookie: Person | null = who, mode = 'development') {
  const headers = new Headers()
  if (who) headers.set('Cf-Access-Jwt-Assertion', who)
  if (cookie) headers.set('Cookie', sessionCookie + '=' + token(cookie))
  const worker = campaignRegisterFixtureRoutes(async subject =>
    subject && Object.hasOwn(people, subject) ? { subject, email: subject + '@example.invalid', expiresAt: expiration } : undefined,
  { query: db.query.bind(db) })
  return worker.fetch(new Request('https://campaign.example.invalid' + path, { headers }), { APP_MODE: mode })
}
const register = (mandate: string, query = range, id = campaign) => campaignRegisterPath(mandate, id) + '?' + query

beforeAll(async () => {
  db = new PGlite()
  for (const name of ['0001_iam_foundation', '0003_iam_lifecycle', '0005_agenda', '0009_staging_iam_agenda_role'])
    await db.exec(await readFile(new URL('../../database/postgres/' + name + '.sql', import.meta.url), 'utf8'))
  for (const name of ['campaign-register', 'campaign-completion'])
    await db.exec(await readFile(new URL('../fixtures/' + name + '.sql', import.meta.url), 'utf8'))
  await db.exec(`
    INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Fixture'),('fixture-other','Different');
    INSERT INTO ayn_office.access_events VALUES ('fixture-office','fixture-event','Simulasi'),('fixture-office','fixture-other-event','Simulasi lain'),('fixture-other','fixture-event','Simulasi');
    INSERT INTO ayn_campaign_fixture.campaigns VALUES
      ('fixture-office','fixture-campaign','fixture-event'),
      ('fixture-other','fixture-campaign','fixture-event'),
      ('fixture-office','fixture-empty','fixture-event');
  `)
  for (const person of Object.keys(people) as Person[]) {
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)', [person, person + '@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at,revoked_at) VALUES ($1,$2,1,$3,$4)',
      [await hashToken(token(person)), person, expiration, person === 'revoked' ? 2 : null])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
    ('owner-mandate','owner','fixture-office',NULL,'owner',NULL,1,$1),
    ('assistant-mandate','assistant','fixture-office',NULL,'assistant','owner-mandate',1,$1),
    ('event-mandate','lead','fixture-office','fixture-event','event_lead','assistant-mandate',1,$1),
    ('wrong-event-mandate','wrongEvent','fixture-office','fixture-other-event','event_lead','assistant-mandate',1,$1),
    ('other-mandate','otherWorkspace','fixture-other',NULL,'owner',NULL,1,$1),
    ('revoked-mandate','revoked','fixture-office',NULL,'owner',NULL,1,$1),
    ('expired-mandate','expired','fixture-office',NULL,'owner',NULL,1,2)`, [expiration])
  const start = Date.parse('2026-11-30T17:00:00.000Z'), end = Date.parse('2026-12-31T17:00:00.000Z')
  for (let i=0; i<24; i++) {
    const id = 'fixture-entry-' + String(i).padStart(2, '0')
    await db.query(`INSERT INTO ayn_campaign_fixture.entries VALUES
      ('fixture-office','fixture-campaign',$1,'Simulated','visit','planned',$2,$3,NULL,NULL,1)`, [id,start,start+1])
  }
  await db.query(`INSERT INTO ayn_campaign_fixture.entries VALUES
    ('fixture-office','fixture-campaign','fixture-previous','Previous WIB day','activity','planned',$1,$2,NULL,NULL,1),
    ('fixture-office','fixture-campaign','fixture-next','Next WIB day','activity','planned',$3,$4,NULL,NULL,1),
    ('fixture-other','fixture-campaign','fixture-other-row','Other workspace','activity','planned',$2,$5,NULL,NULL,1)
  `,[start-1,start,end,end+1,start+1])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
}, 20000)
afterAll(async () => { await db?.close() })

it('returns an active read-only view for owner, PA and exact event mandate', async () => {
  for (const [id, who, role] of [['owner-mandate','owner','owner'],['assistant-mandate','assistant','assistant'],['event-mandate','lead','event_lead']] as const) {
    const res = await call(campaignEffectiveMandatePath(id,campaign),who)
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(campaignEffectiveMandate.parse(await res.json())).toMatchObject({
      mandateId: id, role, allowedActions: ['read_register'], campaignId: campaign,
    })
  }
})

it('fails closed on missing session, other subject/event, revoked or expired scope, and production mode', async () => {
  expect((await call(register('owner-mandate'),null)).status).toBe(401)
  expect((await call(register('owner-mandate'),'owner',null)).status).toBe(401)
  for (const [id, who, cookie] of [
    ['owner-mandate','assistant','assistant'], ['wrong-event-mandate','wrongEvent','wrongEvent'],
    ['owner-mandate','otherWorkspace','otherWorkspace'], ['revoked-mandate','revoked','revoked'],
    ['expired-mandate','expired','expired'], ['owner-mandate','owner','assistant'],
  ] as const) expect((await call(register(id),who,cookie)).status).toBe(404)
  expect((await call(register('owner-mandate'), 'owner', 'owner', 'production')).status).toBe(404)
})

it('pages ties in stable ascending WIB-start and ID order, excluding both wrong workspace and outside date', async () => {
  const r = await call(register('owner-mandate'))
  expect(r.status).toBe(200)
  const first = campaignRegisterPage.parse(await r.json())
  expect(first.entries).toHaveLength(20)
  expect(first.next).toEqual({ afterAt: '2026-11-30T17:00:00.000Z', afterId: 'fixture-entry-19' })
  const next = range + '&' + new URLSearchParams(first.next!)
  const page2 = campaignRegisterPage.parse(await (await call(register('event-mandate',next),'lead')).json())
  expect(page2.entries.map(r => r.id)).toEqual(['fixture-entry-20','fixture-entry-21','fixture-entry-22','fixture-entry-23'])
  expect(page2.next).toBeNull()
  expect(page2.entries.every(r => r.links.length === 0)).toBe(true)
  const isolated = campaignRegisterPage.parse(await (await call(register('other-mandate',range),'otherWorkspace')).json())
  expect(isolated.entries.map(r => r.id)).toEqual(['fixture-other-row'])
})

it('returns an authorized empty array, rejects duplicate query keys and denies writes', async () => {
  const empty = await call(register('owner-mandate',range,'fixture-empty'))
  expect(empty.status).toBe(200)
  expect(campaignRegisterPage.parse(await empty.json())).toMatchObject({ entries: [], next: null })
  expect((await call(register('owner-mandate',range + '&from=2026-12-02'))).status).toBe(400)
  expect((await call(register('owner-mandate',range + '&afterId=fixture-entry-1'))).status).toBe(400)
  await expect(db.query("DELETE FROM ayn_campaign_fixture.entries")).rejects.toMatchObject({ code: '42501' })
})


function operationsCall(path: string, who: Person | null, init: RequestInit = {}, mode = 'development') {
  const headers = new Headers(init.headers)
  if (who) {
    headers.set('Cf-Access-Jwt-Assertion', who)
    headers.set('Cookie', sessionCookie + '=' + token(who))
  }
  const fixture = campaignOperationsFixtureRoutes(async subject =>
    subject && Object.hasOwn(people, subject) ? { subject, email: subject + '@example.invalid', expiresAt: expiration } : undefined,
  db)
  return fixture.fetch(new Request('https://campaign.example.invalid' + path, { ...init, headers }), { APP_MODE: mode })
}

const reconcile = (mandate = 'owner-mandate', suffix = '') =>
  campaignReconciliationPath(mandate, campaign) + '?' + range + suffix
const complete = (mandate = 'event-mandate') => campaignCompletionPath(mandate, campaign)
const payload = {
  entryId: 'fixture-entry-03', requestId: 'fixture-completion-one', expectedVersion: 1,
  occurredAt: '2026-12-01T02:00:00.000Z', nonPersonalEvidenceRef: 'fixture-evidence',
}
const post = (body: unknown, origin = 'https://campaign.example.invalid'): RequestInit => ({
  method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})

it('records C02 under exact event mandate, replays once, and projects it into C01 and C04 before filtering', async () => {
  const original = campaignReconciliationResult.parse(await (await operationsCall(reconcile(), 'owner')).json())
  expect(original.counts).toEqual({ scheduled: 24, open: 24, completed: 0, cancelled: 0, inconsistent: 0 })
  const [created, replay] = await Promise.all([
    operationsCall(complete(), 'lead', post(payload)),
    operationsCall(complete(), 'lead', post(payload)),
  ])
  expect([created.status, replay.status].sort()).toEqual([200, 201])
  for (const res of [created, replay]) {
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(campaignCompletionResult.parse(await res.json())).toMatchObject({
      entryId: payload.entryId, version: 2, occurredAt: payload.occurredAt, nonPersonalEvidenceRef: payload.nonPersonalEvidenceRef,
      status: res.status === 201 ? 'recorded' : 'replayed',
    })
  }
  for (const [actor, mandate, body] of [
    ['lead', 'event-mandate', { ...payload, expectedVersion: 2, requestId: 'fixture-different' }],
    ['lead', 'event-mandate', { ...payload, nonPersonalEvidenceRef: null }],
    ['owner', 'owner-mandate', payload],
  ] as const) expect((await operationsCall(complete(mandate), actor, post(body))).status).toBe(409)

  const filtered = await operationsCall(register('event-mandate', range + '&status=completed'), 'lead')
  expect(campaignRegisterPage.parse(await filtered.json())).toMatchObject({
    entries: [{ id: payload.entryId, version: 2, status: 'completed',
      actual: { occurredAt: payload.occurredAt, nonPersonalEvidenceRef: payload.nonPersonalEvidenceRef } }],
  })
  const detail = await operationsCall(reconcile('event-mandate', '&entryId=' + payload.entryId), 'lead')
  expect(campaignReconciliationResult.parse(await detail.json())).toMatchObject({
    counts: { scheduled: 24, open: 23, completed: 1, cancelled: 0, inconsistent: 0 },
    source: { entryId: payload.entryId, state: 'completed', provenance: 'completion_log', actualAt: payload.occurredAt },
  })
  const { rows } = await db.query(`SELECT (SELECT count(*)::int FROM ayn_campaign_fixture.completions) AS events,status,version
    FROM ayn_campaign_fixture.entries WHERE id='fixture-entry-03'`)
  expect(rows).toEqual([{ events: 1, status: 'planned', version: 1 }])
})

it('fails closed on invalid sessions, cross-scope requests, untrusted POST origins and oversized bodies', async () => {
  const other = { ...payload, requestId: 'fixture-denied', entryId: 'fixture-entry-04' }
  for (const [actor, mandate] of [
    ['wrongEvent','wrong-event-mandate'], ['otherWorkspace','owner-mandate'], ['revoked','revoked-mandate'], ['expired','expired-mandate'],
  ] as const) {
    expect((await operationsCall(reconcile(mandate), actor)).status).toBe(404)
    expect((await operationsCall(complete(mandate), actor, post(other))).status).toBe(404)
  }
  expect((await operationsCall(reconcile(), null)).status).toBe(401)
  expect((await operationsCall(complete(), null, post(other))).status).toBe(401)
  expect((await operationsCall(complete(), 'lead', post(other, 'https://else.example.invalid'))).status).toBe(403)
  expect((await operationsCall(complete(), 'lead', post(other), 'production')).status).toBe(404)
  expect((await operationsCall(reconcile(), 'lead', {}, 'production')).status).toBe(404)
  expect((await operationsCall(complete(), 'lead', post({ ...other, occurredAt: '2099-01-01T00:00:00.000Z' }))).status).toBe(400)
  expect((await operationsCall(complete(), 'lead', post({ ...other, nonPersonalEvidenceRef: 'x'.repeat(2200) }))).status).toBe(413)
  expect((await operationsCall(reconcile('owner-mandate', '&from=2026-12-02'), 'owner')).status).toBe(400)
  expect((await operationsCall(reconcile('owner-mandate', '&entryId=fixture-previous'), 'owner')).status).toBe(404)
  const { rows } = await db.query("SELECT count(*)::int AS count FROM ayn_campaign_fixture.completions WHERE request_id='fixture-denied'")
  expect(rows).toEqual([{ count: 0 }])
})
