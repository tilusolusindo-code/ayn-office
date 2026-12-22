import { describe, expect, it } from 'vitest'
import { annualFactCounts, annualPeriods } from '../../apps/office/src/annual-period'

const workspaceId = 'synthetic-office'
const fact = (id: string, utc: string, source = 'pora') => ({
  id, workspaceId, source, occurredAtMs: Date.parse(utc),
})
const months = { workspaceId, fromYear: 2027, throughYear: 2028, cadence: 'month' } as const
const yearRange = { ...months, cadence: 'year' } as const

describe('annual reporting periods (Asia/Jakarta)', () => {
  it('enumerates adjacent half-open calendar boundaries across two years', () => {
    const periods = annualPeriods(2027, 2028, 'month')
    expect(periods).toHaveLength(24)
    expect(periods[0]).toEqual({ key: '2027-01', startMs: Date.parse('2026-12-31T17:00:00Z'), endMs: Date.parse('2027-01-31T17:00:00Z') })
    expect(periods[13]).toEqual({ key: '2028-02', startMs: Date.parse('2028-01-31T17:00:00Z'), endMs: Date.parse('2028-02-29T17:00:00Z') })
    expect(periods.every((period, i) => i === 0 || period.startMs === periods[i - 1]?.endMs)).toBe(true)
  })

  it('groups synthetic facts consistently at month, quarter and year boundaries', () => {
    const facts = Object.freeze([
      Object.freeze(fact('before-scope', '2026-12-31T16:59:59.999Z')),
      Object.freeze(fact('one', '2027-12-31T16:59:59.999Z')),
      Object.freeze(fact('one', '2027-12-31T17:00:00Z', 'agenda')),
      Object.freeze(fact('two', '2028-03-31T17:00:00Z')),
      Object.freeze(fact('after-scope', '2028-12-31T17:00:00Z')),
    ])
    const bounds = (counts: ReturnType<typeof annualFactCounts>) =>
      counts.filter(period => period.observedCount !== null).map(period => [period.key, period.observedCount])
    expect(bounds(annualFactCounts(months, facts))).toEqual([['2027-12', 1], ['2028-01', 1], ['2028-04', 1]])
    expect(bounds(annualFactCounts({ ...months, cadence: 'quarter' }, facts))).toEqual([['2027-Q4', 1], ['2028-Q1', 1], ['2028-Q2', 1]])
    expect(bounds(annualFactCounts(yearRange, facts))).toEqual([['2027', 1], ['2028', 2]])
    expect(annualFactCounts(yearRange, [...facts].reverse())).toEqual(annualFactCounts(yearRange, facts))
  })

  it('keeps unverified absence distinct from verified zero and partial evidence', () => {
    const counts = annualFactCounts({ ...months, completePeriodKeys: ['2027-02'] }, [
      fact('one', '2027-03-05T12:00:00Z'),
    ])
    expect(counts[0]).toMatchObject({ key: '2027-01', coverage: 'unknown', observedCount: null })
    expect(counts[1]).toMatchObject({ key: '2027-02', coverage: 'complete', observedCount: 0 })
    expect(counts[2]).toMatchObject({ key: '2027-03', coverage: 'partial', observedCount: 1 })
  })

  it('rejects duplicates, foreign workspaces, invalid times and out-of-scope coverage', () => {
    const row = fact('one', '2027-01-01T00:00:00Z')
    expect(() => annualFactCounts(yearRange, [row, { ...row }])).toThrow('Duplicate fact')
    expect(() => annualFactCounts(yearRange, [{ ...row, workspaceId: 'synthetic-foreign' }])).toThrow('Invalid fact scope')
    expect(() => annualFactCounts(yearRange, [{ ...row, occurredAtMs: NaN }])).toThrow('epoch millisecond')
    expect(() => annualFactCounts({ ...yearRange, completePeriodKeys: ['2029'] }, [])).toThrow('Unknown complete period')
    expect(() => annualPeriods(2028, 2027, 'month')).toThrow('Invalid report period')
  })
})
