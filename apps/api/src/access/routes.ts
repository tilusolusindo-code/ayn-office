import { ACCEPT_INVITATION_PATH, API_V1, SESSION_PATH, invitationClaim } from '@ayn/contracts'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { getCookie, setCookie } from 'hono/cookie'
import { validateEnv } from '../env'
import type { WorkerBindings } from '../env'
import { createAccessVerifier } from './identity'
import { accessRepository, hashToken, opaqueToken } from './repository'

const sessionCookie = '__Host-ayn_session'
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'Strict', path: '/' } as const
type AccessEnv = { Bindings: WorkerBindings }

function sessionId(context: Context<AccessEnv>) {
  const token = getCookie(context, sessionCookie)
  return token && /^[a-f0-9]{64}$/.test(token) ? token : undefined
}

export function accessRoutes(verifyAccess = createAccessVerifier()) {
  const router = new Hono<AccessEnv>()

  router.use(`${API_V1}/auth/*`, async (context, next) => {
    if (context.req.method !== 'GET' && context.req.method !== 'HEAD'
      && context.req.header('Origin') !== new URL(context.req.url).origin) {
      return context.json({ error: { code: 'forbidden' } }, 403)
    }
    await next()
  })

  async function identify(context: Context<AccessEnv>) {
    validateEnv(context.env)
    const identity = await verifyAccess(context.req.header('Cf-Access-Jwt-Assertion'), context.env)
    if (!identity) return undefined

    const db = context.env.DB
    if (!db) throw new Error('D1 binding is required')
    return { identity, repository: accessRepository(db) }
  }

  router.post(
    ACCEPT_INVITATION_PATH,
    bodyLimit({ maxSize: 1024, onError: (context) => context.json({ error: { code: 'invalid_request' } }, 413) }),
    async (context) => {
      const access = await identify(context)
      if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)
      if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
        return context.json({ error: { code: 'invalid_request' } }, 415)
      }

      const claim = invitationClaim.safeParse(await context.req.json().catch(() => null))
      if (!claim.success) return context.json({ error: { code: 'invalid_request' } }, 400)
      if (!await access.repository.acceptInvitation(access.identity, claim.data.token)) {
        return context.json({ error: { code: 'invalid_invitation' } }, 403)
      }
      return context.body(null, 204)
    },
  )

  router.post(SESSION_PATH, async (context) => {
    const access = await identify(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)

    const now = Math.floor(Date.now() / 1000)
    const expiresAt = Math.min(access.identity.expiresAt, now + 8 * 3600)
    const token = opaqueToken()
    if (!await access.repository.startSession(access.identity, await hashToken(token), expiresAt)) {
      return context.json({ error: { code: 'forbidden' } }, 403)
    }

    setCookie(context, sessionCookie, token, { ...cookieOptions, maxAge: expiresAt - now })
    return context.body(null, 204)
  })

  router.get(SESSION_PATH, async (context) => {
    const token = sessionId(context)
    const access = token && await identify(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)

    const mandates = await access.repository.listMandates(access.identity, await hashToken(token))
    if (!mandates.length) return context.json({ error: { code: 'unauthorized' } }, 401)
    return context.json({ email: access.identity.email, mandates })
  })

  router.delete(SESSION_PATH, async (context) => {
    const token = sessionId(context)
    if (token) {
      validateEnv(context.env)
      const db = context.env.DB
      if (!db) throw new Error('D1 binding is required')
      await accessRepository(db).revokeSession(await hashToken(token))
    }
    setCookie(context, sessionCookie, '', { ...cookieOptions, maxAge: 0 })
    return context.body(null, 204)
  })

  router.get(`${API_V1}/access/workspaces/:workspaceId`, async (context) => {
    const token = sessionId(context)
    const access = token && await identify(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)

    const workspace = context.req.param('workspaceId')
    const event = context.req.query('event') ?? null
    const division = context.req.query('division') ?? null
    const validId = (id: string) => /^[A-Za-z0-9_-]{1,128}$/.test(id)
    if (!validId(workspace) || (event !== null && !validId(event))
      || (division !== null && (!event || !validId(division)))) {
      return context.json({ error: { code: 'invalid_request' } }, 400)
    }
    if (!await access.repository.canReadScope(access.identity, await hashToken(token), workspace, event, division)) {
      return context.json({ error: { code: 'not_found' } }, 404)
    }
    return context.body(null, 204)
  })

  return router
}
