import { describe, expect, it } from 'vitest'
import { formatWibRange } from '../../apps/office/src/wib-display'

describe('Google Calendar import and conflict review time', () => {
  it('labels both WIB dates when a UTC interval crosses midnight in Jakarta', () => {
    expect(formatWibRange('2090-02-01T16:45:00Z', '2090-02-01T17:15:00Z'))
      .toMatch(/1 Feb 2090.+23[.:]45.+2 Feb 2090.+00[.:]15 WIB/u)
  })
  it('presents equivalent offset representations identically', () => {
    expect(formatWibRange('2090-02-02T00:15:00+07:00', '2090-02-02T01:15:00+07:00'))
      .toBe(formatWibRange('2090-02-01T17:15:00Z', '2090-02-01T18:15:00Z'))
  })
})
