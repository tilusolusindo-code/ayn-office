import { ACCEPT_INVITATION_PATH, API_V1, SESSION_PATH, invitationClaim } from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { setCookie } from 'hono/cookie'
import { validateEnv } from '../env'
import { createAccessVerifier } from './identity'
import { accessRepository, hashToken, opaqueToken } from './repository'

import { accessIdentityAuth, requireD1, sameOrigin, sessionCookie, sessionId } from './auth'
import type { AccessEnv } from './auth'
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'Strict', path: '/' } as const
export function accessRoutes(
  verifyAccess = createAccessVerifier(),
  repository: (env:AccessEnv['Bindings'])=>ReturnType<typeof accessRepository> = env=>accessRepository(requireD1(env)),
) {
  const router = new Hono<AccessEnv>()
  const { identify, session } = accessIdentityAuth(verifyAccess)

  router.use(`${API_V1}/auth/*`, async (context, next) => {
    if (context.req.method !== 'GET' && context.req.method !== 'HEAD'
      && !sameOrigin(context)) {
      return context.json({ error: { code: 'forbidden' } }, 403)
    }
    await next()
  })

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
      if (!await repository(context.env).acceptInvitation(access.identity, claim.data.token)) {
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
    if (!await repository(context.env).startSession(access.identity, await hashToken(token), expiresAt)) {
      return context.json({ error: { code: 'forbidden' } }, 403)
    }

    setCookie(context, sessionCookie, token, { ...cookieOptions, maxAge: expiresAt - now })
    return context.body(null, 204)
  })

  router.get(SESSION_PATH, async (context) => {
    const access = await session(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)

    const mandates = await repository(context.env).listMandates(access.identity, access.idHash)
    if (!mandates.length) return context.json({ error: { code: 'unauthorized' } }, 401)
    return context.json({ email: access.identity.email, mandates })
  })

  router.delete(SESSION_PATH, async (context) => {
    const token = sessionId(context)
    if (token) {
      validateEnv(context.env)
      await repository(context.env).revokeSession(await hashToken(token))
    }
    setCookie(context, sessionCookie, '', { ...cookieOptions, maxAge: 0 })
    return context.body(null, 204)
  })

  router.get(`${API_V1}/access/workspaces/:workspaceId`, async (context) => {
    const access = await session(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)

    const workspace = context.req.param('workspaceId')
    const event = context.req.query('event') ?? null
    const division = context.req.query('division') ?? null
    const validId = (id: string) => /^[A-Za-z0-9_-]{1,128}$/.test(id)
    if (!validId(workspace) || (event !== null && !validId(event))
      || (division !== null && (!event || !validId(division)))) {
      return context.json({ error: { code: 'invalid_request' } }, 400)
    }
    if (!await repository(context.env).canReadScope(access.identity, access.idHash, workspace, event, division)) {
      return context.json({ error: { code: 'not_found' } }, 404)
    }
    return context.body(null, 204)
  })

  return router
}
