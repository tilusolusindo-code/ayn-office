import { API_V1, agendaId, googleSyncConsent, workspaceId } from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { accessIdentityAuth, requireD1, sameOrigin } from '../access/auth'
import type {AccessIdentity} from '../access/identity'
import type {WorkerBindings} from '../env'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import { createAccessVerifier } from '../access/identity'
import { opaqueToken } from '../access/repository'
import { googleSettings } from '../google/client'
import { agendaSyncAccess, agendaSyncJobs } from './repository'
import { runAgendaSync } from './service'

type SyncEnv = AccessEnv & {
  Variables: {
    access: NonNullable<Awaited<ReturnType<ReturnType<typeof accessIdentityAuth>['session']>>>
    target: { workspace: string; agenda: string; subject: string }
  }
}
const base = `${API_V1}/workspaces/:workspaceId/agenda/:agendaId/google`

interface AgendaSyncRepositories {
  access(env:WorkerBindings, identity:AccessIdentity, hash:string, workspace:string):ReturnType<typeof agendaSyncAccess>
  jobs(env:WorkerBindings):ReturnType<typeof agendaSyncJobs>
}

const d1Repositories:AgendaSyncRepositories = {
  access:(env,identity,hash,workspace)=>agendaSyncAccess(requireD1(env),identity,hash,workspace),
  jobs:env=>agendaSyncJobs(requireD1(env)),
}

export function agendaSyncRoutes(
  verify: AccessVerifier = createAccessVerifier(),
  request: typeof fetch = fetch,
  repositories:AgendaSyncRepositories = d1Repositories,
) {
  const router = new Hono<SyncEnv>()
  const { session } = accessIdentityAuth(verify)
  const authorize = createMiddleware<SyncEnv>(async (context, next) => {
    if (context.req.method !== 'GET' && !sameOrigin(context)) {
      return context.json({ error: { code: 'forbidden' } }, 403)
    }
    const access = await session(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)
    const workspace = workspaceId.safeParse(context.req.param('workspaceId'))
    const agenda = agendaId.safeParse(context.req.param('agendaId'))
    if (!workspace.success || !agenda.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    context.set('access', access)
    context.set('target', { workspace: workspace.data, agenda: agenda.data, subject: access.identity.subject })
    await next()
  })
  const limit = bodyLimit({
    maxSize: 2048,
    onError: (context) => context.json({ error: { code: 'invalid_request' } }, 413),
  })

  router.get(base, authorize, async (context) => {
    const { access: { identity, idHash }, target } = context.var
    const status = await repositories.access(context.env, identity, idHash, target.workspace).status(target.agenda)
    if (status === undefined) return context.json({ error: { code: 'not_found' } }, 404)
    return context.json({ sync: status })
  })

  router.post(base, authorize, limit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const consent = googleSyncConsent.safeParse(await context.req.json().catch(() => null))
    if (!consent.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const { access: { identity, idHash }, target } = context.var
    const access = repositories.access(context.env, identity, idHash, target.workspace)
    const existing = await access.status(target.agenda)
    if (existing === undefined) return context.json({ error: { code: 'not_found' } }, 404)
    const settings = googleSettings(context.env, new URL(context.req.url).origin)
    if (!settings) return context.json({ error: { code: 'unavailable' } }, 503)
    if (!await access.connect(target.agenda, consent.data.meet, opaqueToken().slice(0, 32))) {
      return context.json({ error: { code: 'conflict' } }, 409)
    }
    await runAgendaSync(repositories.jobs(context.env), settings, request, target)
    return context.json({ sync: await access.status(target.agenda) })
  })

  router.post(`${base}/retry`, authorize, async (context) => {
    const { access: { identity, idHash }, target } = context.var
    const access = repositories.access(context.env, identity, idHash, target.workspace)
    const existing = await access.status(target.agenda)
    if (!existing?.canManage) return context.json({ error: { code: 'not_found' } }, 404)
    const settings = googleSettings(context.env, new URL(context.req.url).origin)
    if (!settings) return context.json({ error: { code: 'unavailable' } }, 503)
    if (!await access.retry(target.agenda)) return context.json({ error: { code: 'conflict' } }, 409)
    await runAgendaSync(repositories.jobs(context.env), settings, request, target)
    return context.json({ sync: await access.status(target.agenda) })
  })

  return router
}
