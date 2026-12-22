import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import {
  campaignPlanLifecycleRequest, campaignPlanLifecycleResult,
} from '../../../../packages/contracts/src/campaign-plan-lifecycle'
import { delegationId } from '../../../../packages/contracts/src/delegation'
import { accessIdentityAuth, sameOrigin } from '../access/auth'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import type { TransactionClient } from '../access/postgres-delegation'
import { changeFixtureCampaignPlan } from './fixture-plan-lifecycle'

const path = '/api/v1/campaigns/:mandateId/:campaignId/plan'
const fixtureId = /^fixture-[a-z0-9-]{1,60}$/

/** Disposable, explicitly opted-in router. Never mount in a cloud Worker. */
export function campaignPlanLifecycleFixtureRoutes(verify: AccessVerifier, db: TransactionClient) {
  const router = new Hono<AccessEnv>()
  const { session } = accessIdentityAuth(verify)
  router.onError((_error, c) => c.json({ error: { code: 'unavailable' } }, 503, { 'Cache-Control': 'no-store' }))
  router.post(path, async (c, next) => {
    c.header('Cache-Control', 'no-store')
    if (c.env.APP_MODE !== 'development') return c.json({ error: { code: 'not_found' } }, 404)
    if (!sameOrigin(c)) return c.json({ error: { code: 'forbidden' } }, 403)
    if (new URL(c.req.url).searchParams.size || c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json')
      return c.json({ error: { code: 'invalid_request' } }, 400)
    await next()
  }, bodyLimit({ maxSize: 2_048, onError: c => c.json({ error: { code: 'invalid_request' } }, 413) }), async c => {
    const access = await session(c)
    if (!access) return c.json({ error: { code: 'unauthorized' } }, 401)
    const mandate = delegationId.safeParse(c.req.param('mandateId'))
    const campaignId = c.req.param('campaignId')
    if (!mandate.success || !fixtureId.test(campaignId)) return c.json({ error: { code: 'not_found' } }, 404)
    const input = campaignPlanLifecycleRequest.safeParse(await c.req.json().catch(() => null))
    if (!input.success) return c.json({ error: { code: 'invalid_request' } }, 400)
    const result = await changeFixtureCampaignPlan(db, { ...access, mandateId: mandate.data, campaignId }, input.data)
    if (result.status === 'conflict') return c.json({ error: { code: 'conflict' } }, 409)
    if (result.status === 'not_found') return c.json({ error: { code: 'not_found' } }, 404)
    if (result.status === 'invalid_request') return c.json({ error: { code: 'invalid_request' } }, 400)
    return c.json(campaignPlanLifecycleResult.parse(result), result.status === 'recorded' && result.action === 'create' ? 201 : 200)
  })
  return router
}
