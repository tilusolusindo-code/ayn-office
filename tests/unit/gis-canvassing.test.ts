import { describe, expect, it } from 'vitest'
import {
  CANVASSING_DISCLAIMER, CanvassingRuleError, allowedNext, canvassingStatuses, summarize, transition,
  type CanvassingUnit,
} from '../../apps/office/src/gis-canvassing.ts'

const unit = (over: Partial<CanvassingUnit> = {}): CanvassingUnit => ({ areaCode: '31.71.01.1001', unit: 'RW 01', status: 'belum', households: 0, ...over })
const AT = '2026-12-29T04:00:00.000Z'
const code = (fn: () => unknown) => { try { fn() } catch (e) { return e instanceof CanvassingRuleError ? e.code : 'other' } return 'none' }

describe('canvassing transitions', () => {
  it('moves one step forward and logs the event', () => {
    const r = transition(unit(), { to: 'staf', at: AT, households: 24 })
    expect(r.unit).toMatchObject({ status: 'staf', households: 24 })
    expect(r.event).toEqual({ areaCode: '31.71.01.1001', unit: 'RW 01', from: 'belum', to: 'staf', at: AT })
  })
  it('requires aggregate households when work starts', () => {
    expect(code(() => transition(unit(), { to: 'staf', at: AT }))).toBe('households_required')
    expect(code(() => transition(unit(), { to: 'staf', at: AT, households: 0 }))).toBe('households_required')
  })
  it('rejects skipping steps and no-op changes', () => {
    expect(code(() => transition(unit(), { to: 'dikunjungi', at: AT, households: 5 }))).toBe('skips_step')
    expect(code(() => transition(unit({ status: 'staf', households: 3 }), { to: 'staf', at: AT }))).toBe('same_status')
  })
  it('allows a single step back only with a note, and clears households at belum', () => {
    const u = unit({ status: 'staf', households: 30 })
    expect(code(() => transition(u, { to: 'belum', at: AT }))).toBe('note_required_for_rollback')
    const r = transition(u, { to: 'belum', at: AT, note: 'Salah wilayah' })
    expect(r.unit).toMatchObject({ status: 'belum', households: 0 })
    expect(r.event.note).toBe('Salah wilayah')
  })
  it('validates households, note length and timestamp', () => {
    const u = unit({ status: 'staf', households: 3 })
    expect(code(() => transition(u, { to: 'siap_pimpinan', at: AT, households: -1 }))).toBe('households_invalid')
    expect(code(() => transition(u, { to: 'siap_pimpinan', at: AT, households: 1.5 }))).toBe('households_invalid')
    expect(code(() => transition(u, { to: 'siap_pimpinan', at: AT, households: 100_001 }))).toBe('households_invalid')
    expect(code(() => transition(u, { to: 'siap_pimpinan', at: AT, note: 'x'.repeat(121) }))).toBe('note_too_long')
    expect(code(() => transition(u, { to: 'siap_pimpinan', at: 'bukan tanggal' }))).toBe('invalid_timestamp')
  })
  it('does not mutate its input', () => {
    const u = unit()
    const snapshot = JSON.stringify(u)
    transition(u, { to: 'staf', at: AT, households: 9 })
    expect(JSON.stringify(u)).toBe(snapshot)
  })
  it('exposes exactly one forward and one back step', () => {
    expect(allowedNext('belum')).toEqual({ forward: 'staf' })
    expect(allowedNext('siap_pimpinan')).toEqual({ forward: 'dikunjungi', back: 'staf' })
    expect(allowedNext('dikunjungi')).toEqual({ back: 'siap_pimpinan' })
    expect(canvassingStatuses).toHaveLength(4)
  })
})

describe('canvassing summary', () => {
  it('returns zeros for no units (no NaN)', () => {
    const s = summarize([])
    expect(s).toMatchObject({ total: 0, started: 0, visited: 0, startedPct: 0, visitedPct: 0, households: 0, coverageSpread: 0, areasWithoutActivity: 0 })
  })
  it('counts coverage per area and the spread between areas', () => {
    const s = summarize([
      unit({ areaCode: 'A', unit: 'RW 01', status: 'dikunjungi', households: 10 }),
      unit({ areaCode: 'A', unit: 'RW 02', status: 'staf', households: 20 }),
      unit({ areaCode: 'B', unit: 'RW 01' }),
      unit({ areaCode: 'B', unit: 'RW 02' }),
    ])
    expect(s).toMatchObject({ total: 4, started: 2, visited: 1, startedPct: 50, visitedPct: 25, households: 30, areasWithoutActivity: 1, coverageSpread: 100 })
    expect(s.areas).toEqual([
      { areaCode: 'A', total: 2, started: 2, visited: 1, coveragePct: 100 },
      { areaCode: 'B', total: 2, started: 0, visited: 0, coveragePct: 0 },
    ])
  })
  it('always carries the activity-not-support disclaimer', () => {
    expect(summarize([]).disclaimer).toBe(CANVASSING_DISCLAIMER)
    expect(CANVASSING_DISCLAIMER).toMatch(/bukan dukungan politik/)
  })
  it('has no field that could hold a person, address or contact', () => {
    const keys = Object.keys(unit()).sort()
    expect(keys).toEqual(['areaCode', 'households', 'status', 'unit'])
  })
})
