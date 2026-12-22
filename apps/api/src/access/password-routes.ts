import { API_V1 } from '@ayn/contracts'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, setCookie } from 'hono/cookie'
import { validateEnv } from '../env'
import { accessIdentityAuth, requireD1, sameOrigin, sessionCookie } from './auth'
import type { AccessEnv } from './auth'
import { createAccessVerifier } from './identity'
import { passwordLength } from './password'
import { allowAddress, linkTarget, passwordLogin, sessionSeconds } from './password-login'
import type { postgresPasswords } from './postgres-password'
import { issueSetupToken, redeemSetupToken, setupTokenSeconds } from './password-setup'

export const passwordPaths = {
  link: `${API_V1}/auth/password-links`,
  set: `${API_V1}/auth/password`,
  login: `${API_V1}/auth/login`,
  change: `${API_V1}/auth/password-change`,
} as const

export type PasswordStore = ReturnType<typeof postgresPasswords>

function d1Passwords(env: AccessEnv['Bindings']): PasswordStore {
  const db = () => requireD1(env)
  return {
    allowAddress: (address) => allowAddress(db(), address),
    login: (email, password) => passwordLogin(db(), email, password),
    linkTarget: (actor, idHash, email) => linkTarget(db(), actor, idHash, email),
    issueSetupToken: (subject, issuedBy) => issueSetupToken(db(), subject, issuedBy),
    redeemSetupToken: (token, password) => redeemSetupToken(db(), token, password),
  }
}

async function fields(context: Context<AccessEnv>, names: string[]) {
  if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return undefined
  const body: unknown = await context.req.json().catch(() => null)
  if (!body || typeof body !== 'object') return undefined
  const values = names.map((name) => (body as Record<string, unknown>)[name])
  return values.every((value) => typeof value === 'string') ? values as string[] : undefined
}
const normalizeEmail = (email: string) => email.trim().toLowerCase()
// bcrypt (PostgreSQL) only reads 72 bytes, so every store refuses longer passwords instead of cutting them.
const acceptable = (password: string) => password.length >= passwordLength.min && password.length <= passwordLength.max
  && new TextEncoder().encode(password).length <= 72

export function passwordRoutes(verifyAccess = createAccessVerifier(), passwords = d1Passwords) {
  const router = new Hono<AccessEnv>()
  const { session } = accessIdentityAuth(verifyAccess)
  const invalid = { error: { code: 'invalid_request' } }

  for (const path of Object.values(passwordPaths)) {
    router.use(path, bodyLimit({ maxSize: 2048, onError: (context) => context.json(invalid, 413) }))
    router.use(path, async (context, next) => {
      if (!sameOrigin(context)) return context.json({ error: { code: 'forbidden' } }, 403)
      validateEnv(context.env)
      await next()
    })
  }

  router.post(passwordPaths.link, async (context) => {
    const access = await session(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)
    const body = await fields(context, ['email'])
    if (!body) return context.json(invalid, 400)
    const store = passwords(context.env)
    const target = await store.linkTarget(access.identity.subject, access.idHash, normalizeEmail(body[0]!))
    if (!target) return context.json({ error: { code: 'forbidden' } }, 403)
    const token = await store.issueSetupToken(target, access.identity.subject)
    return context.json({ token, expiresInSeconds: setupTokenSeconds }, 201)
  })

  router.post(passwordPaths.set, async (context) => {
    const body = await fields(context, ['token', 'password'])
    if (!body) return context.json(invalid, 400)
    const [token, password] = body as [string, string]
    if (!acceptable(password)) return context.json(invalid, 400)
    if (!/^[a-f0-9]{64}$/.test(token) || !await passwords(context.env).redeemSetupToken(token, password)) {
      return context.json({ error: { code: 'invalid_link' } }, 403)
    }
    return context.body(null, 204)
  })

  router.post(passwordPaths.login, async (context) => {
    const body = await fields(context, ['email', 'password'])
    if (!body || body[0]!.length > 254 || !body[0]!.includes('@') || body[1]!.length > passwordLength.max) return context.json(invalid, 400)
    // Cloudflare sets this header; clients cannot choose it.
    const address = context.req.header('CF-Connecting-IP')
    if (address && !await passwords(context.env).allowAddress(address)) return context.json({ error: { code: 'too_many_attempts' } }, 429)
    const result = await passwords(context.env).login(normalizeEmail(body[0]!), body[1]!)
    if (result.status === 'limited') return context.json({ error: { code: 'too_many_attempts' } }, 429)
    if (result.status === 'rejected') return context.json({ error: { code: 'unauthorized' } }, 401)
    setCookie(context, sessionCookie, result.token,
      { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', maxAge: sessionSeconds })
    return context.body(null, 204)
  })

  router.post(passwordPaths.change, async (context) => {
    const access = await session(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)
    const body = await fields(context, ['current', 'password'])
    const [current, password] = (body ?? ['', '']) as [string, string]
    if (!current || current.length > passwordLength.max
      || !acceptable(password)) return context.json(invalid, 400)
    const store = passwords(context.env)
    // Re-checking the current password shares the per-email attempt limit with login.
    const checked = await store.login(access.identity.email, current)
    if (checked.status === 'limited') return context.json({ error: { code: 'too_many_attempts' } }, 429)
    if (checked.status === 'rejected') return context.json({ error: { code: 'wrong_password' } }, 403)
    const token = await store.issueSetupToken(access.identity.subject, access.identity.subject)
    if (!await store.redeemSetupToken(token, password)) return context.json({ error: { code: 'conflict' } }, 409)
    // Saving a password revokes every session, so this browser signs in again.
    deleteCookie(context, sessionCookie, { path: '/', secure: true })
    return context.body(null, 204)
  })

  return router
}
