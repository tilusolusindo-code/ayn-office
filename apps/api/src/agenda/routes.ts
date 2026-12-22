import { API_V1, agendaCancel, agendaCreate, agendaId, agendaRange, agendaUpdate, briefingRange, workspaceId } from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { accessIdentityAuth, requireD1, sameOrigin } from '../access/auth'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import { createAccessVerifier } from '../access/identity'
import type { AccessIdentity } from '../access/identity'
import { agendaRepository } from './repository'

type AgendaEnv = AccessEnv & { Variables: { agenda: ReturnType<typeof agendaRepository> } }
const base = `${API_V1}/workspaces/:workspaceId/agenda`

export function agendaRoutes(
  verifyAccess: AccessVerifier = createAccessVerifier(),
  repository: (env:AccessEnv['Bindings'],identity:AccessIdentity,idHash:string, workspace: string)=>ReturnType<typeof agendaRepository> =
    (env,identity,idHash, workspace)=>agendaRepository(requireD1(env),identity,idHash, workspace),
) {
  const router = new Hono<AgendaEnv>()
  const { session } = accessIdentityAuth(verifyAccess)
  const authorize = createMiddleware<AgendaEnv>(async (context, next) => {
    const access = await session(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)
    const workspace = workspaceId.safeParse(context.req.param('workspaceId'))
    if (!workspace.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    context.set('agenda', repository(context.env, access.identity, access.idHash, workspace.data))
    await next()
  })

  const mutation = createMiddleware<AgendaEnv>(async (context, next) => {
    if (!sameOrigin(context)) return context.json({ error: { code: 'forbidden' } }, 403)
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    await next()
  })
  const limit = bodyLimit({
    maxSize: 16_384,
    onError: (context) => context.json({ error: { code: 'invalid_request' } }, 413),
  })

  router.get(base, authorize, async (context) => {
    const range = agendaRange.safeParse(context.req.query())
    if (!range.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const page = await context.var.agenda.list(range.data)
    if (!page) return context.json({ error: { code: 'not_found' } }, 404)
    return context.json(page)
  })

  router.get(`${base}/briefing`, authorize, async (context) => {
    const range = briefingRange.safeParse(context.req.query())
    if (!range.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const summary = await context.var.agenda.briefing(range.data)
    if (!summary) return context.json({ error: { code: 'not_found' } }, 404)
    return context.json(summary)
  })

  router.get(`${base}/:id`, authorize, async (context) => {
    const id = agendaId.safeParse(context.req.param('id'))
    if (!id.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const agenda = await context.var.agenda.get(id.data)
    if (!agenda) return context.json({ error: { code: 'not_found' } }, 404)
    return context.json(agenda)
  })

  router.post(base, mutation, authorize, limit, async (context) => {
    const input = agendaCreate.safeParse(await context.req.json().catch(() => null))
    if (!input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.agenda.create(input.data)
    if (result.status === 'hidden') return context.json({ error: { code: 'not_found' } }, 404)
    if (result.status === 'conflict') return context.json({ error: { code: 'conflict' } }, 409)
    return context.json({ id: result.id, version: result.version }, result.status === 'created' ? 201 : 200)
  })

  router.patch(`${base}/:id`, mutation, authorize, limit, async (context) => {
    const id = agendaId.safeParse(context.req.param('id'))
    const change = agendaUpdate.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !change.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.agenda.update(id.data, change.data)
    if (result.status === 'hidden') return context.json({ error: { code: 'not_found' } }, 404)
    if (result.status === 'conflict') return context.json({ error: { code: 'conflict' } }, 409)
    return context.json({ id: result.id, version: result.version })
  })

  router.post(`${base}/:id/cancel`, mutation, authorize, limit, async (context) => {
    const id = agendaId.safeParse(context.req.param('id'))
    const change = agendaCancel.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !change.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.agenda.update(id.data, change.data)
    if (result.status === 'hidden') return context.json({ error: { code: 'not_found' } }, 404)
    if (result.status === 'conflict') return context.json({ error: { code: 'conflict' } }, 409)
    return context.json({ id: result.id, version: result.version })
  })

  return router
}
