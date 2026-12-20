import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { executiveBriefingRoutes } from '../../apps/api/src/analytics/executive-briefing-routes'
import { sessionCookie } from '../../apps/api/src/access/auth'
import {
  executiveBriefingAnyResponse, executiveBriefingPath, executiveBriefingResponse, executiveBriefingRuntimeResponse,
} from '../../packages/contracts/src/executive-briefing'
import { at, env, expiresAt, origin, people, seedExecutiveBriefingFixture, token } from '../support/executive-briefing-fixture'
import type { Person } from '../support/executive-briefing-fixture'

let db: PGlite
type Options = {
  who?: Person | null; cookie?: Person | null; workspace?: string; mandate?: string;
  query?: string; instant?: number; failure?: boolean;
}
function call({
  who = 'owner', cookie = who, workspace = 'fixture-office', mandate = 'fixture-owner',
  query = 'mandateId=' + mandate, instant = at, failure = false,
}: Options = {}) {
  const router = executiveBriefingRoutes(async identity => identity && Object.hasOwn(people, identity)
    ? { subject: identity, email: identity + '@example.invalid', expiresAt } : undefined, () => {
    if (failure) throw new Error('concealed provider error')
    return db
  }, () => instant)
  const headers = new Headers()
  if (who) headers.set('Cf-Access-Jwt-Assertion', who)
  if (cookie) headers.set('Cookie', sessionCookie + '=' + token(cookie))
  return router.fetch(new Request(origin + executiveBriefingPath(workspace) + '?' + query, { headers }), env)
}
beforeAll(async () => {
  db = new PGlite()
  await seedExecutiveBriefingFixture(db)
  await db.exec(`RESET ROLE;
    INSERT INTO ayn_office.workspaces VALUES ('runtime-office','private label');
    INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,starts_at,expires_at)
      VALUES ('runtime-office-owner','owner','runtime-office','owner',1,${expiresAt});
    SET ROLE ayn_staging_iam_agenda;
  `)
}, 25000)
afterAll(async () => { await db?.close() })

it('reads current rows beyond list caps under the actual RLS role, without emitting summaries from the fixture contract', async () => {
  const got = await call()
  expect(got.status).toBe(200)
  expect(got.headers.get('Cache-Control')).toBe('no-store')
  const body = await got.text()
  expect(body).not.toMatch(/PRIVATE|fixture-assistant|agenda-0|approval-0/)
  const value = executiveBriefingRuntimeResponse.parse(JSON.parse(body))
  expect(executiveBriefingResponse.safeParse(value).success).toBe(false)
  expect(executiveBriefingAnyResponse.safeParse(value).success).toBe(true)
  expect(value).toMatchObject({
    synthetic: false, businessDate: '2026-12-20', asOf: '2026-12-19T17:00:00.000Z',
    agenda: { scheduled: 34, ongoing: 1 }, tasks: { open: 24, overdue: 23, submitted: 1 },
    approvals: { pendingReview: 22 },
  })
  expect(await (await call({ who: 'assistant', mandate: 'fixture-assistant' })).json()).toMatchObject({
    tasks: { open: 24, overdue: 24, submitted: 1 }, approvals: { pendingReview: 1 },
  })
})

it('honors WIB inclusive starts/exclusive ends, the due instant, and authorized zero with normal IDs', async () => {
  const nextMs = executiveBriefingRuntimeResponse.parse(await (await call({ instant: at + 1 })).json())
  expect(nextMs).toMatchObject({ agenda: { scheduled: 34, ongoing: 33 }, tasks: { overdue: 24 } })
  const nextDay = executiveBriefingRuntimeResponse.parse(await (await call({ instant: at + 86400000 })).json())
  expect(nextDay).toMatchObject({ businessDate: '2026-12-21', agenda: { scheduled: 1, ongoing: 1 } })
  const empty = await call({ workspace: 'runtime-office', mandate: 'runtime-office-owner' })
  expect(empty.status).toBe(200)
  expect(executiveBriefingRuntimeResponse.parse(await empty.json())).toMatchObject({
    agenda: { scheduled: 0, ongoing: 0 }, tasks: { open: 0, overdue: 0, submitted: 0 }, approvals: { pendingReview: 0 },
  })
})

it('denies wrong workspace and unavailable roles, revoked or expired mandates, borrowed sessions, and user chosen cutoffs', async () => {
  for (const opts of [
    { who: 'assistant', mandate: 'fixture-owner' }, { cookie: 'assistant' }, { workspace: 'fixture-other' },
    { workspace: 'runtime-office' }, { who: 'lead', mandate: 'fixture-lead' },
    { who: 'treasurer', mandate: 'fixture-treasurer' }, { who: 'revoked', mandate: 'fixture-revoked' },
    { who: 'expired', mandate: 'fixture-expired' },
  ] as const) {
    const got = await call(opts)
    expect(got.status).toBe(404)
    expect(await got.json()).toEqual({ error: { code: 'not_found' } })
  }
  for (const [options, status, code] of [
    [{ query: 'mandateId=fixture-owner&asOf=2026-11-20' }, 400, 'invalid_request'],
    [{ query: 'mandateId=fixture-owner&mandateId=fixture-owner' }, 400, 'invalid_request'],
    [{ cookie: null }, 401, 'unauthorized'], [{ failure: true }, 503, 'unavailable'],
  ] as const) {
    const got = await call(options)
    expect(got.status).toBe(status)
    expect(got.headers.get('Cache-Control')).toBe('no-store')
    expect(await got.json()).toEqual({ error: { code } })
  }
})
