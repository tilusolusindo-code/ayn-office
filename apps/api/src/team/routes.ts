import { delegationId, delegationScopesQuery, teamCommentCreate, teamCommentsQuery, teamTaskId, teamTransferInput } from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { accessIdentityAuth, requireD1, sameOrigin } from '../access/auth'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import { createAccessVerifier } from '../access/identity'
import type {AccessIdentity} from '../access/identity'
import type {WorkerBindings} from '../env'
import { teamRepository } from './repository'
import { teamAttachmentRoutes } from './attachment-routes'
import {teamCoreRoutes} from './core-routes'

type Repository=Pick<ReturnType<typeof teamRepository>,'comments'|'addComment'|'transferOptions'|'transfer'>
type TeamEnv = AccessEnv & { Variables: { team: Repository } }
const base = '/api/v1/team/:mandateId'

export function teamCollaborationRoutes(
  verify:AccessVerifier,
  repository:(env:WorkerBindings,identity:AccessIdentity,hash:string,mandate:string)=>Repository =
    (env,identity,hash,mandate)=>teamRepository(requireD1(env),identity,hash,mandate),
) {
  const router = new Hono<TeamEnv>()
  const { session } = accessIdentityAuth(verify)

  const authorize = createMiddleware<TeamEnv>(async (context, next) => {
    if (context.req.method !== 'GET' && !sameOrigin(context)) {
      return context.json({ error: { code: 'forbidden' } }, 403)
    }
    const access = await session(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)
    const mandate = delegationId.safeParse(context.req.param('mandateId'))
    if (!mandate.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    context.set('team', repository(context.env,access.identity,access.idHash,mandate.data))
    await next()
  })

  const limit = bodyLimit({ maxSize: 10000, onError: (context) => context.json({ error: { code: 'invalid_request' } }, 413) })

  router.get(base + '/tasks/:id/comments', authorize, async (context) => {
    const id = teamTaskId.safeParse(context.req.param('id'))
    const query = teamCommentsQuery.safeParse(context.req.query())
    if (!id.success || !query.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const page = await context.var.team.comments(id.data, query.data)
    return page ? context.json(page) : context.json({ error: { code: 'not_found' } }, 404)
  })

  router.post(base + '/tasks/:id/comments', authorize, limit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const id = teamTaskId.safeParse(context.req.param('id'))
    const input = teamCommentCreate.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.team.addComment(id.data, input.data)
    if (result === 'created' || result === 'replayed') return context.json({ id: input.data.id }, result === 'created' ? 201 : 200)
    return context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })

  router.get(base + '/tasks/:id/transfer-options', authorize, async (context) => {
    const id = teamTaskId.safeParse(context.req.param('id'))
    const query = delegationScopesQuery.safeParse(context.req.query())
    if (!id.success || !query.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const page = await context.var.team.transferOptions(id.data, query.data.after)
    return page ? context.json(page) : context.json({ error: { code: 'not_found' } }, 404)
  })

  router.post(base + '/tasks/:id/transfer', authorize, limit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const id = teamTaskId.safeParse(context.req.param('id'))
    const input = teamTransferInput.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.team.transfer(id.data, input.data)
    if (result === 'updated') return context.body(null, 204)
    return context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })

  return router
}

export function teamRoutes(verify:AccessVerifier=createAccessVerifier()) {
  return new Hono<AccessEnv>()
    .route('/',teamCollaborationRoutes(verify))
    .route('/',teamCoreRoutes(verify))
    .route('/',teamAttachmentRoutes(verify))
}
