// Canvassing work management — pure rules, no I/O, no personal data.
// Status model and aggregation for GIS "pra-kampanye". See
// docs/GIS_CANVASSING_MANAGEMENT_DESIGN_2026-12-29.md.
//
// Hard rules encoded here:
//  - A unit is an area unit (e.g. RW) with an aggregate household count. No person, address or contact.
//  - Status moves one step at a time; going back needs a note and is logged (append-only history).
//  - Summaries measure activity and coverage. They never infer support or win probability.

export const canvassingStatuses = ['belum', 'staf', 'siap_pimpinan', 'dikunjungi'] as const
export type CanvassingStatus = (typeof canvassingStatuses)[number]

export const canvassingLabel: Record<CanvassingStatus, string> = {
  belum: 'Belum digarap',
  staf: 'Canvasing staf',
  siap_pimpinan: 'Siap kunjungan pimpinan',
  dikunjungi: 'Dikunjungi pimpinan',
}

export const CANVASSING_DISCLAIMER = 'Mengukur aktivitas dan cakupan wilayah; bukan dukungan politik atau peluang menang.'

export const MAX_HOUSEHOLDS = 100_000
export const MAX_NOTE = 120

export interface CanvassingUnit {
  /** Stable area code (kelurahan/kecamatan code). Not a person or address. */
  areaCode: string
  /** Area unit label such as "RW 03". */
  unit: string
  status: CanvassingStatus
  /** Aggregate households recorded in this unit. 0 while status is "belum". */
  households: number
}

export interface CanvassingEvent {
  areaCode: string
  unit: string
  from: CanvassingStatus
  to: CanvassingStatus
  at: string
  note?: string
}

export type CanvassingErrorCode =
  | 'same_status' | 'skips_step' | 'note_required_for_rollback' | 'note_too_long'
  | 'households_invalid' | 'households_required' | 'households_must_be_zero' | 'invalid_timestamp'

export class CanvassingRuleError extends Error {
  constructor(readonly code: CanvassingErrorCode) { super(code) }
}

const index = (s: CanvassingStatus) => canvassingStatuses.indexOf(s)

/** Statuses reachable from `status`: one step forward, or one step back (back needs a note). */
export function allowedNext(status: CanvassingStatus): { forward?: CanvassingStatus; back?: CanvassingStatus } {
  const i = index(status)
  const out: { forward?: CanvassingStatus; back?: CanvassingStatus } = {}
  const forward = canvassingStatuses[i + 1]
  const back = canvassingStatuses[i - 1]
  if (forward) out.forward = forward
  if (back) out.back = back
  return out
}

export interface TransitionInput {
  to: CanvassingStatus
  at: string
  note?: string
  /** Required when moving out of "belum"; ignored (kept) otherwise unless provided. */
  households?: number
}

export function transition(unit: CanvassingUnit, input: TransitionInput): { unit: CanvassingUnit; event: CanvassingEvent } {
  if (Number.isNaN(Date.parse(input.at))) throw new CanvassingRuleError('invalid_timestamp')
  if (input.to === unit.status) throw new CanvassingRuleError('same_status')
  const step = index(input.to) - index(unit.status)
  if (Math.abs(step) !== 1) throw new CanvassingRuleError('skips_step')
  const note = input.note?.trim()
  if (note && note.length > MAX_NOTE) throw new CanvassingRuleError('note_too_long')
  if (step < 0 && !note) throw new CanvassingRuleError('note_required_for_rollback')

  let households = unit.households
  if (input.households !== undefined) {
    if (!Number.isInteger(input.households) || input.households < 0 || input.households > MAX_HOUSEHOLDS)
      throw new CanvassingRuleError('households_invalid')
    households = input.households
  }
  if (input.to === 'belum') {
    // Rolling back to "belum" clears the aggregate; the history keeps the earlier figure in earlier events.
    households = 0
  } else if (unit.status === 'belum' && households < 1) {
    throw new CanvassingRuleError('households_required')
  }

  const next: CanvassingUnit = { ...unit, status: input.to, households }
  const event: CanvassingEvent = { areaCode: unit.areaCode, unit: unit.unit, from: unit.status, to: input.to, at: input.at, ...(note ? { note } : {}) }
  return { unit: next, event }
}

export interface AreaCoverage {
  areaCode: string
  total: number
  started: number
  visited: number
  /** Share of units with status other than "belum", 0..100, rounded. */
  coveragePct: number
}

export interface CanvassingSummary {
  total: number
  byStatus: Record<CanvassingStatus, number>
  started: number
  visited: number
  startedPct: number
  visitedPct: number
  households: number
  areas: AreaCoverage[]
  /** Areas with no unit started yet — where work is still missing. */
  areasWithoutActivity: number
  /** Gap between best and worst area coverage (percentage points). 0 when fewer than two areas. */
  coverageSpread: number
  disclaimer: string
}

const pct = (part: number, whole: number) => (whole === 0 ? 0 : Math.round((part / whole) * 100))

export function summarize(units: readonly CanvassingUnit[]): CanvassingSummary {
  const byStatus: Record<CanvassingStatus, number> = { belum: 0, staf: 0, siap_pimpinan: 0, dikunjungi: 0 }
  const perArea = new Map<string, { total: number; started: number; visited: number }>()
  let households = 0
  for (const u of units) {
    byStatus[u.status]++
    households += u.households
    const a = perArea.get(u.areaCode) ?? { total: 0, started: 0, visited: 0 }
    a.total++
    if (u.status !== 'belum') a.started++
    if (u.status === 'dikunjungi') a.visited++
    perArea.set(u.areaCode, a)
  }
  const total = units.length
  const started = total - byStatus.belum
  const visited = byStatus.dikunjungi
  const areas: AreaCoverage[] = [...perArea.entries()]
    .map(([areaCode, a]) => ({ areaCode, ...a, coveragePct: pct(a.started, a.total) }))
    .sort((x, y) => x.areaCode.localeCompare(y.areaCode))
  const coverages = areas.map((a) => a.coveragePct)
  return {
    total, byStatus, started, visited,
    startedPct: pct(started, total), visitedPct: pct(visited, total),
    households, areas,
    areasWithoutActivity: areas.filter((a) => a.started === 0).length,
    coverageSpread: coverages.length < 2 ? 0 : Math.max(...coverages) - Math.min(...coverages),
    disclaimer: CANVASSING_DISCLAIMER,
  }
}
