import { createRemoteJWKSet, jwtVerify } from 'jose'
import type { JWTVerifyGetKey } from 'jose'
import type { WorkerBindings } from '../env'

export interface AccessIdentity {
  subject: string
  email: string
  expiresAt: number
}

const keySets = new Map<string, JWTVerifyGetKey>()

function cloudflareKeys(issuer: string) {
  let keys = keySets.get(issuer)
  if (!keys) {
    keys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer), { timeoutDuration: 3_000 })
    keySets.set(issuer, keys)
  }
  return keys
}

export function createAccessVerifier(resolveKeys = cloudflareKeys) {
  return async (assertion: string | undefined, bindings: WorkerBindings): Promise<AccessIdentity | undefined> => {
    if (!assertion || assertion.length > 16_384) return

    const domain = bindings.ACCESS_TEAM_DOMAIN
    const audience = bindings.ACCESS_AUDIENCE
    if (!domain || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/.test(domain)
      || !audience || !/^[a-f0-9]{64}$/.test(audience)) {
      throw new Error('Access issuer and audience are required')
    }

    const issuer = `https://${domain}`
    try {
      const { payload } = await jwtVerify(assertion, resolveKeys(issuer), {
        issuer,
        audience,
        algorithms: ['RS256'],
        requiredClaims: ['sub', 'email', 'iat', 'exp'],
      })
      if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 255
        || typeof payload.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)
        || payload.email.length > 254 || !Number.isSafeInteger(payload.exp)) return

      return { subject: payload.sub, email: payload.email.toLowerCase(), expiresAt: payload.exp! }
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ERR_JWKS_TIMEOUT') throw error
      return
    }
  }
}
