import { approvalCreate, approvalDecision, approvalId, approvalQuery, delegationId } from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { accessIdentityAuth, requireD1, sameOrigin } from '../access/auth'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import { createAccessVerifier } from '../access/identity'
import type {AccessIdentity} from '../access/identity'
import type {WorkerBindings} from '../env'
import { approvalsRepository } from './repository'

type ApprovalEnv = AccessEnv & { Variables: { approvals: ReturnType<typeof approvalsRepository> } }
const base = '/api/v1/approvals/:mandateId'

export function approvalRoutes(
  verify:AccessVerifier=createAccessVerifier(),
  repository:(env:WorkerBindings,identity:AccessIdentity,hash:string,mandate:string)=>ReturnType<typeof approvalsRepository> =
    (env,identity,hash,mandate)=>approvalsRepository(requireD1(env),identity,hash,mandate),
) {
  const router = new Hono<ApprovalEnv>()
  const { session } = accessIdentityAuth(verify)
  const authorize = createMiddleware<ApprovalEnv>(async (context, next) => {
    if (context.req.method !== 'GET' && !sameOrigin(context)) return context.json({ error: { code: 'forbidden' } }, 403)
    const access = await session(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)
    const mandate = delegationId.safeParse(context.req.param('mandateId'))
    if (!mandate.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    context.set('approvals', repository(context.env,access.identity,access.idHash,mandate.data))
    await next()
  })
  const jsonLimit = bodyLimit({ maxSize: 10000, onError: (context) => context.json({ error: { code: 'invalid_request' } }, 413) })

  router.get(base, authorize, async (context) => {
    const query = approvalQuery.safeParse(context.req.query())
    if (!query.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const page = await context.var.approvals.list(query.data)
    return page ? context.json(page) : context.json({ error: { code: 'not_found' } }, 404)
  })

  router.post(base, authorize, jsonLimit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const input = approvalCreate.safeParse(await context.req.json().catch(() => null))
    if (!input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.approvals.create(input.data)
    if (result === 'created' || result === 'replayed') return context.json({ id: input.data.id }, result === 'created' ? 201 : 200)
    return context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })

  router.patch(base + '/:id', authorize, jsonLimit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const id = approvalId.safeParse(context.req.param('id'))
    const input = approvalDecision.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.approvals.decide(id.data, input.data)
    if (result === 'updated') return context.body(null, 204)
    return context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })
  return router
}
