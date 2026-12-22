import { agendaPeriod, dateInput } from './agenda-period'

export type AnnualCadence = 'month' | 'quarter' | 'year'
type AnnualPeriod = { key: string; startMs: number; endMs: number }
type AnnualScope = Readonly<{
  workspaceId: string
  fromYear: number
  throughYear: number
  cadence: AnnualCadence
  /** Supply only when the caller has verified all underlying pages/sources. */
  completePeriodKeys?: readonly string[]
}>
export type AnnualFact = Readonly<{
  workspaceId: string
  source: string
  id: string
  occurredAtMs: number
}>

const cadenceMonths: Record<AnnualCadence, number> = { month: 1, quarter: 3, year: 12 }

function periodKey(year: number, month: number, cadence: AnnualCadence) {
  if (cadence === 'year') return String(year)
  if (cadence === 'quarter') return year + '-Q' + (Math.floor((month - 1) / 3) + 1)
  return year + '-' + String(month).padStart(2, '0')
}

function monthStart(year: number, month: number) {
  const key = year + '-' + String(month).padStart(2, '0') + '-01'
  return +agendaPeriod(key, 'month').start
}

/** Calendar periods in Asia/Jakarta, inclusive of the start and exclusive of the end. */
export function annualPeriods(fromYear: number, throughYear: number, cadence: AnnualCadence): AnnualPeriod[] {
  const step = cadenceMonths[cadence]
  if (!Number.isInteger(step) || !Number.isInteger(fromYear) || !Number.isInteger(throughYear) ||
      fromYear < 1000 || throughYear > 9998 || fromYear > throughYear) {
    throw new RangeError('Invalid report period')
  }

  const periods: AnnualPeriod[] = []
  let startMs = monthStart(fromYear, 1)
  for (let year = fromYear; year <= throughYear; year++) {
    for (let month = 1; month <= 12; month += step) {
      const endMs = month + step <= 12 ? monthStart(year, month + step) : monthStart(year + 1, 1)
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
        throw new RangeError('Invalid report boundary')
      }
      periods.push({ key: periodKey(year, month, cadence), startMs, endMs })
      startMs = endMs
    }
  }
  return periods
}

/** Internal helper: authorize/load a single workspace and select fact revisions before calling.
 * Counts only submitted facts, never infers coverage, and does not modify facts. */
export function annualFactCounts(scope: AnnualScope, facts: readonly AnnualFact[]) {
  if (!scope.workspaceId.trim()) throw new TypeError('Workspace required')
  const periods = annualPeriods(scope.fromYear, scope.throughYear, scope.cadence)
  const complete = new Set(scope.completePeriodKeys)
  const byPeriod = new Map(periods.map(({ key }) => [key, 0]))
  for (const key of complete) {
    if (!byPeriod.has(key)) throw new RangeError('Unknown complete period')
  }

  const first = periods[0]!
  const last = periods.at(-1)!
  const seen = new Set<string>()
  for (const fact of facts) {
    if (fact.workspaceId !== scope.workspaceId || !fact.source.trim() || !fact.id.trim()) {
      throw new TypeError('Invalid fact scope or identity')
    }
    const at = fact.occurredAtMs
    if (!Number.isSafeInteger(at) || !Number.isFinite(+new Date(at))) {
      throw new TypeError('Fact requires an epoch millisecond timestamp')
    }

    const identity = JSON.stringify([fact.source, fact.id])
    if (seen.has(identity)) throw new TypeError('Duplicate fact')
    seen.add(identity)
    if (at < first.startMs || at >= last.endMs) continue

    const [year, month] = dateInput(new Date(at)).split('-').map(Number)
    const key = periodKey(year!, month!, scope.cadence)
    const count = byPeriod.get(key)
    if (count === undefined) throw new RangeError('Fact period not found')
    byPeriod.set(key, count + 1)
  }

  return periods.map(period => {
    const observedCount = byPeriod.get(period.key)!
    const coverage = complete.has(period.key) ? 'complete' : observedCount > 0 ? 'partial' : 'unknown'
    return { ...period, coverage, observedCount: coverage === 'unknown' ? null : observedCount }
  })
}
