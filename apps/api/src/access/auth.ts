import type { Context } from 'hono'
import { getCookie } from 'hono/cookie'
import { validateEnv } from '../env'
import type { WorkerBindings } from '../env'
import type { createAccessVerifier } from './identity'
import { hashToken } from './repository'

export const sessionCookie = '__Host-ayn_session'
export type AccessEnv = { Bindings: WorkerBindings }
export type AccessVerifier = ReturnType<typeof createAccessVerifier>

export function sameOrigin<E extends AccessEnv>(context: Context<E>) {
  return context.req.header('Origin') === new URL(context.req.url).origin
}

export function sessionId<E extends AccessEnv>(context: Context<E>) {
  const token = getCookie(context, sessionCookie)
  return token && /^[a-f0-9]{64}$/.test(token) ? token : undefined
}

export function accessAuth(verifyAccess: AccessVerifier) {
  async function identify<E extends AccessEnv>(context: Context<E>) {
    validateEnv(context.env)
    const identity = await verifyAccess(context.req.header('Cf-Access-Jwt-Assertion'), context.env)
    if (!identity) return undefined
    const db = context.env.DB
    if (!db) throw new Error('D1 binding is required')
    return { identity, db }
  }

  async function session<E extends AccessEnv>(context: Context<E>) {
    const token = sessionId(context)
    const access = token && await identify(context)
    return access ? { ...access, idHash: await hashToken(token) } : undefined
  }

  return { identify, session }
}
