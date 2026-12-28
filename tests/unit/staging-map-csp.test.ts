import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { stagingMapEnabled, widenStagingCsp } from '../../apps/office/staging-csp.ts'

const headers = readFileSync('apps/office/public/_headers', 'utf8')
const cspOf = (h: string) => h.match(/Content-Security-Policy:\s*(.+)/)![1]!

describe('staging map CSP', () => {
  it('enables only for staging target with explicit flag', () => {
    expect(stagingMapEnabled({})).toBe(false)
    expect(stagingMapEnabled({ AYN_STAGING_GIS_EXTERNAL_MAP: 'true' })).toBe(false)
    expect(stagingMapEnabled({ AYN_OFFICE_TARGET: 'postgres-production', AYN_STAGING_GIS_EXTERNAL_MAP: 'true' })).toBe(false)
    expect(stagingMapEnabled({ AYN_OFFICE_TARGET: 'postgres-staging' })).toBe(false)
    expect(stagingMapEnabled({ AYN_OFFICE_TARGET: 'postgres-staging', AYN_STAGING_GIS_EXTERNAL_MAP: 'true' })).toBe(true)
  })
  it('keeps the committed _headers at the 9 locked directives', () => {
    expect(cspOf(headers).split(';').length).toBe(9)
    expect(cspOf(headers)).not.toMatch(/img-src|connect-src/)
  })
  it('widens only img-src and connect-src with exact hosts', () => {
    const csp = cspOf(widenStagingCsp(headers))
    expect(csp).toContain("img-src 'self' data: blob: https://tile.openstreetmap.org")
    expect(csp).toContain("connect-src 'self' https://tile.openstreetmap.org https://gis-dpmptsp.jakarta.go.id")
    expect(csp).toContain("script-src 'self'")
    expect(csp).not.toMatch(/\*|unsafe/)
  })
  it('refuses to widen a drifted base policy', () => {
    expect(() => widenStagingCsp(headers.replace("object-src 'none'", "object-src 'self'"))).toThrow(/drifted/)
  })
})
