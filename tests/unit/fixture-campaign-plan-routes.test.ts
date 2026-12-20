import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { campaignPlanLifecyclePath, campaignPlanLifecycleRequest, campaignPlanLifecycleResult } from '../../packages/contracts/src/campaign-plan-lifecycle'
import { campaignRegisterPage, campaignRegisterPath } from '../../packages/contracts/src/campaign-register'
import { sessionCookie } from '../../apps/api/src/access/auth'
import { hashToken } from '../../apps/api/src/access/repository'
import { campaignPlanLifecycleFixtureRoutes } from '../../apps/api/src/campaign/fixture-plan-routes'
import { campaignOperationsFixtureRoutes } from '../../apps/api/src/campaign/register-routes'

const origin = 'https://campaign.example.invalid'
const campaign = 'fixture-campaign'
const path = campaignPlanLifecyclePath('fixture-owner-mandate', campaign)
const otherPath = campaignPlanLifecyclePath('fixture-other-mandate', campaign)
const expiration = Math.floor(Date.now() / 1000)+3600
const subjects = { owner: '1', other: '2' } as const
type Subject = keyof typeof subjects
const token = (p: Subject) => subjects[p].repeat(64)
const identity = async (p?: string) => p && Object.hasOwn(subjects, p)
  ? { subject: p, email: p+'@example.invalid', expiresAt: expiration }
  : undefined
const data = {
  action: 'create', requestId: 'fixture-plan-http-1', entryId: 'fixture-plan-http-entry', title: 'Kunjungan sintetis',
  kind: 'visit', startsAt: '2026-01-02T17:00:00.000Z', endsAt: '2026-01-02T18:00:00.000Z',
}
const cancel = { action: 'cancel', requestId: 'fixture-cancel-http-1', entryId: data.entryId, expectedVersion: 1 }
const header = (p: Subject) => ({ 'Cf-Access-Jwt-Assertion': p, Cookie: sessionCookie+'='+token(p) })
let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  for (const name of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role'])
    await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
  for (const name of ['campaign-register','campaign-completion','campaign-plan-lifecycle'])
    await db.exec(await readFile(new URL('../fixtures/'+name+'.sql',import.meta.url),'utf8'))
  await db.exec(`
    INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Synthetic'),('fixture-other','Other');
    INSERT INTO ayn_office.access_events VALUES ('fixture-office','fixture-event','Event');
    INSERT INTO ayn_campaign_fixture.campaigns VALUES ('fixture-office','fixture-campaign','fixture-event');
    INSERT INTO ayn_office.identities VALUES ('owner','owner@example.invalid',1),('other','other@example.invalid',1);
  `)
  for (const p of Object.keys(subjects) as Subject[]) {
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
      [await hashToken(token(p)),p,expiration])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
    ('fixture-owner-mandate','owner','fixture-office',NULL,'owner',NULL,1,$1),
    ('fixture-other-mandate','other','fixture-other',NULL,'owner',NULL,1,$1)`,[expiration])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
}, 20_000)
afterAll(async () => { await db?.close() })

function post(target: string, body: unknown, subject: Subject | null = 'owner',
  overrides: Record<string,string> = {}, mode = 'development') {
  const router = campaignPlanLifecycleFixtureRoutes(identity, db)
  const headers = { Origin:origin, 'Content-Type':'application/json', ...(subject ? header(subject) : {}), ...overrides }
  return router.fetch(new Request(origin+target, { method:'POST', headers, body:JSON.stringify(body) }), { APP_MODE:mode })
}
async function register(status: string) {
  const read = campaignOperationsFixtureRoutes(identity, db)
  const url = origin+campaignRegisterPath('fixture-owner-mandate',campaign)+
    '?from=2026-01-03&toExclusive=2026-01-04&status='+encodeURIComponent(status)
  const response = await read.fetch(new Request(url, { headers:header('owner') }), { APP_MODE:'development' })
  return campaignRegisterPage.parse(await response.json())
}

it('runs client contract to authenticated lifecycle and the existing register projection', async () => {
  const validated = campaignPlanLifecycleRequest.parse(data)
  const created = await post(path,validated)
  expect(created.status).toBe(201)
  expect(created.headers.get('Cache-Control')).toBe('no-store')
  expect(campaignPlanLifecycleResult.parse(await created.json())).toEqual({
    status:'recorded', action:'create', entryId:data.entryId, version:1,
  })
  expect((await register('planned')).entries).toMatchObject([{ id:data.entryId, status:'planned', version:1 }])
  const retry = await post(path,validated)
  expect(retry.status).toBe(200)
  expect(campaignPlanLifecycleResult.parse(await retry.json()).status).toBe('replayed')
  expect((await post(path,{ ...cancel,expectedVersion:2 })).status).toBe(409)
  const cancelled = await post(path,campaignPlanLifecycleRequest.parse(cancel))
  expect(cancelled.status).toBe(200)
  expect(campaignPlanLifecycleResult.parse(await cancelled.json())).toMatchObject({
    status:'recorded', action:'cancel', entryId:data.entryId, version:2,
  })
  expect((await register('planned')).entries).toEqual([])
  expect((await register('cancelled')).entries).toMatchObject([{ id:data.entryId, status:'cancelled', version:2 }])
})

it('rejects missing access, wrong workspace, unauthorized origin, malformed or large bodies and nondevelopment mode', async () => {
  const blocked = { ...data, requestId:'fixture-blocked', entryId:'fixture-blocked-entry' }
  for (const [target,body,subject,headers,mode,status] of [
    [path,blocked,null,{},'development',401],
    [path,blocked,'other',{},'development',404],
    [otherPath,blocked,'other',{},'development',404],
    [path,blocked,'owner',{ Origin:'https://another.example.invalid' },'development',403],
    [path,blocked,'owner',{ 'Content-Type':'text/plain' },'development',400],
    [path+'?source=unexpected',blocked,'owner',{},'development',400],
    [path,{ ...blocked,startsAt:'2026-02-30T17:00:00.000Z' },'owner',{},'development',400],
    [path,{ ...blocked,title:'x'.repeat(2200) },'owner',{},'development',413],
    [path,blocked,'owner',{},'production',404],
  ] as const) {
    const response = await post(target,body,subject,headers,mode)
    expect(response.status).toBe(status)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  }
  const { rows } = await db.query("SELECT count(*)::int AS n FROM ayn_campaign_fixture.plan_actions WHERE request_id='fixture-blocked'")
  expect(rows).toEqual([{ n:0 }])
})
