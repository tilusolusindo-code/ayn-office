import { API_V1, delegatedHandoverContinuity, delegatedHandoverContinuityQuery, delegatedInvitationCreate, delegatedInvitationsQuery, delegatedMandateHandover, delegatedMandateRenewal, delegatedMandateRoleChange, delegationId, delegationScopesQuery } from '@ayn/contracts'
import type { DelegatedHandoverContinuity, DelegatedMandateRoleChange } from '@ayn/contracts'
import { Hono } from 'hono'
import { z } from 'zod'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import type {WorkerBindings} from '../env'
import { accessIdentityAuth, requireD1, sameOrigin } from './auth'
import type { AccessEnv, AccessVerifier } from './auth'
import { createAccessVerifier } from './identity'
import type { AccessIdentity } from './identity'
import { delegationRepository } from './delegation-repository'

type LegacyDelegationRepository = ReturnType<typeof delegationRepository>
type DelegationRepository = Omit<LegacyDelegationRepository,'listMandates'> & {
  listMandates(after?:string, includeSummary?:boolean, tree?:boolean): ReturnType<LegacyDelegationRepository['listMandates']>
  changeRole?(id: string, input: DelegatedMandateRoleChange): Promise<'changed'|'conflict'|'has_children'|'invalid_role'|'not_found'>
  handoverContinuity?(id: string, includePredecessor?: boolean): Promise<DelegatedHandoverContinuity | null>
}
type DelegationEnv = AccessEnv & { Variables: { delegation: DelegationRepository } }
const base = `${API_V1}/access/delegation/:mandateId`
const mandateListQuery=delegationScopesQuery.extend({includeSummary:z.literal('yes').optional(),view:z.literal('tree').optional()})

type Repositories = (env:WorkerBindings,identity:AccessIdentity,hash:string,mandate:string)=>DelegationRepository

export function delegationRoutes(
  verify: AccessVerifier = createAccessVerifier(),
  repository: Repositories = (env,identity,hash,mandate)=>delegationRepository(requireD1(env),identity,hash,mandate),
) {
  const router = new Hono<DelegationEnv>()
  const { session } = accessIdentityAuth(verify)

  const authorize = createMiddleware<DelegationEnv>(async (context, next) => {
    if (context.req.method !== 'GET' && !sameOrigin(context)) {
      return context.json({ error: { code: 'forbidden' } }, 403)
    }
    const access = await session(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)
    const mandate = delegationId.safeParse(context.req.param('mandateId'))
    if (!mandate.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    context.set('delegation', repository(context.env, access.identity, access.idHash, mandate.data))
    await next()
  })

  const limit = bodyLimit({
    maxSize: 2048,
    onError: (context) => context.json({ error: { code: 'invalid_request' } }, 413),
  })

  router.get(`${base}/scopes`, authorize, async (context) => {
    const page = delegationScopesQuery.safeParse(context.req.query())
    if (!page.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const scopes = await context.var.delegation.scopes(page.data.after)
    return scopes ? context.json(scopes) : context.json({ error: { code: 'not_found' } }, 404)
  })

  router.get(`${base}/invitations`, authorize, async (context) => {
    const page = delegatedInvitationsQuery.safeParse(context.req.query())
    if (!page.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const invites = await context.var.delegation.list(page.data)
    return invites ? context.json(invites) : context.json({ error: { code: 'not_found' } }, 404)
  })

  router.post(`${base}/invitations`, authorize, limit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const input = delegatedInvitationCreate.safeParse(await context.req.json().catch(() => null))
    if (!input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const repository = context.var.delegation
    const invitation = await repository.issue(input.data)
    if (invitation) return context.json(invitation, 201)
    return await repository.canDelegate()
      ? context.json({ error: { code: 'conflict' } }, 409)
      : context.json({ error: { code: 'not_found' } }, 404)
  })

  router.delete(`${base}/invitations/:invitationId`, authorize, async (context) => {
    const invitation = delegationId.safeParse(context.req.param('invitationId'))
    if (!invitation.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    return await context.var.delegation.revoke(invitation.data)
      ? context.body(null, 204)
      : context.json({ error: { code: 'not_found' } }, 404)
  })

  // Retained history does not grant a new live access path. D1 has no continuity adapter.
  router.get(`${base}/invitations/:invitationId/continuity`, async (context, next) => {
    context.header('Cache-Control', 'no-store')
    await next()
  }, authorize, async (context) => {
    const invitation = delegationId.safeParse(context.req.param('invitationId'))
    const params = new URL(context.req.url).searchParams
    const query = delegatedHandoverContinuityQuery.safeParse(context.req.query())
    if (!invitation.success || !query.success || params.getAll('includePredecessor').length > 1) {
      return context.json({ error: { code: 'invalid_request' } }, 400)
    }
    const result = await context.var.delegation.handoverContinuity?.(invitation.data, query.data.includePredecessor === 'yes')
    return result ? context.json(delegatedHandoverContinuity.parse(result))
      : context.json({ error: { code: 'not_found' } }, 404)
  })

  router.get(`${base}/mandates`, async (context, next) => {
    context.header('Cache-Control', 'no-store')
    await next()
  }, authorize, async (context) => {
    const params = new URL(context.req.url).searchParams
    const query = Object.fromEntries(params)
    const page = mandateListQuery.safeParse(query)
    if (!page.success || params.size !== Object.keys(query).length) return context.json({ error: { code: 'invalid_request' } }, 400)
    const includeSummary=page.data.includeSummary==='yes'
    const mandates = await context.var.delegation.listMandates(page.data.after,includeSummary,page.data.view==='tree')
    if (!mandates) return context.json({ error: { code: 'not_found' } }, 404)
    const {entries,next,summary}=mandates
    return context.json({entries,next,...(includeSummary&&summary?{summary}:{})})
  })

  router.patch(`${base}/mandates/:childId`, authorize, limit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const child = delegationId.safeParse(context.req.param('childId'))
    const input = delegatedMandateRenewal.safeParse(await context.req.json().catch(() => null))
    if (!child.success || !input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.delegation.renewMandate(child.data, input.data)
    if (result === 'renewed') return context.body(null, 204)
    return context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })

  router.delete(`${base}/mandates/:childId`, authorize, async (context) => {
    const child = delegationId.safeParse(context.req.param('childId'))
    if (!child.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    return await context.var.delegation.revokeMandate(child.data)
      ? context.body(null, 204)
      : context.json({ error: { code: 'not_found' } }, 404)
  })

  // Owner only, enforced again in SQL. D1 has no adapter, so it answers not_found like any unknown route.
  router.post(`${base}/mandates/:childId/role`, authorize, limit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const child = delegationId.safeParse(context.req.param('childId'))
    const input = delegatedMandateRoleChange.safeParse(await context.req.json().catch(() => null))
    if (!child.success || !input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.delegation.changeRole?.(child.data, input.data) ?? 'not_found'
    if (result === 'changed') return context.body(null, 204)
    if (result === 'invalid_role') return context.json({ error: { code: 'invalid_request' } }, 400)
    return context.json({ error: { code: result } }, result === 'not_found' ? 404 : 409)
  })

  router.post(`${base}/mandates/:childId/handover`, authorize, limit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const child = delegationId.safeParse(context.req.param('childId'))
    const input = delegatedMandateHandover.safeParse(await context.req.json().catch(() => null))
    if (!child.success || !input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.delegation.issueHandover(child.data, input.data)
    if (result.outcome === 'issued') return context.json(result.invitation, 201)
    return context.json({ error: { code: result.outcome } }, result.outcome === 'conflict' ? 409 : 404)
  })

  return router
}
