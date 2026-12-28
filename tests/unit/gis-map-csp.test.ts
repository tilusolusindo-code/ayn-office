import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const headersPath = fileURLToPath(new URL('../../apps/office/public/_headers', import.meta.url))
const headers = readFileSync(headersPath, 'utf8')
const policyLine = headers.split(/\r?\n/).find(line => line.trimStart().startsWith('Content-Security-Policy:'))
const policy = new Map(
  (policyLine?.slice(policyLine.indexOf(':') + 1) ?? '')
    .split(';')
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => {
      const [name, ...values] = part.split(/\s+/)
      return [name, values]
    }),
)

describe('GIS Jakarta Content Security Policy', () => {
  it('allows only the required OpenStreetMap tile and DPMPTSP GIS origins', () => {
    expect(policy.get('connect-src')).toEqual([
      "'self'",
      'https://tile.openstreetmap.org',
      'https://gis-dpmptsp.jakarta.go.id',
    ])
    expect(policy.get('img-src')).toEqual([
      "'self'",
      'data:',
      'blob:',
      'https://tile.openstreetmap.org',
    ])
    expect([...policy.values()].flat().some(value => value === '*')).toBe(false)
  })

  it('keeps the script, object, framing and base-uri restrictions', () => {
    expect(policy.get('script-src')).toEqual(["'self'"])
    expect(policy.get('object-src')).toEqual(["'none'"])
    expect(policy.get('base-uri')).toEqual(["'none'"])
    expect(policy.get('frame-ancestors')).toEqual(["'none'"])
  })
})
