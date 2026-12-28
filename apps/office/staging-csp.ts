// Staging-only CSP widening for the Jakarta reference map.
// Production CSP stays locked by tools/release/verify-production-artifact.mjs.
export const STAGING_MAP_IMG_HOSTS = ['https://tile.openstreetmap.org'] as const
export const STAGING_MAP_CONNECT_HOSTS = ['https://tile.openstreetmap.org', 'https://gis-dpmptsp.jakarta.go.id'] as const

const BASE = ["default-src 'self'", "script-src 'self'", "style-src 'self'", "worker-src 'self'", "manifest-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'"]

export function stagingMapEnabled(env: Record<string, string | undefined>): boolean {
  return env.AYN_OFFICE_TARGET === 'postgres-staging' && env.AYN_STAGING_GIS_EXTERNAL_MAP === 'true'
}

export function widenStagingCsp(headers: string): string {
  const match = headers.match(/^(\s+Content-Security-Policy:\s*)(.+)$/im)
  if (!match) throw new Error('staging-csp: Content-Security-Policy line not found')
  const directives = match[2]!.split(';').map((s) => s.trim()).filter(Boolean)
  if (directives.length !== BASE.length || !BASE.every((d) => directives.includes(d))) {
    throw new Error('staging-csp: base CSP drifted; refusing to widen')
  }
  const widened = [...directives,
    `img-src 'self' data: blob: ${STAGING_MAP_IMG_HOSTS.join(' ')}`,
    `connect-src 'self' ${STAGING_MAP_CONNECT_HOSTS.join(' ')}`].join('; ')
  return headers.replace(match[0], match[1] + widened)
}
