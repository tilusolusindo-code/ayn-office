import { z } from 'zod'
import { geographicActivityFixture } from './geographic-history'
import { replayVerifiedGeographicBoundaryFixtures } from './geographic-boundary-provenance'

const key = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,95}$/)
const plan = z.strictObject({
  synthetic: z.literal(true),
  workspaceId: key,
  datasetId: key,
  boundaryVersion: key,
  boundaryChecksumSha256: z.string().regex(/^[a-f0-9]{64}$/),
  from: z.iso.date(),
  toExclusive: z.iso.date(),
  areaIds: z.array(key).max(64).nullable(),
})

/**
 * Fixture-only planned-area activity coverage. An activity record is not a
 * verified visit, a person reached, political support or an electoral outcome.
 * Caller must authorize the fixture scope before invoking this offline helper.
 */
export async function calculateGeographicFixtureCoverage(input: {
  batch: unknown
  period: unknown
  before: unknown
  after: unknown
  plan: unknown
}) {
  const expected = plan.parse(input.plan)
  const batch = geographicActivityFixture.parse(input.batch)
  const { replay, provenance } = await replayVerifiedGeographicBoundaryFixtures({
    batch: { ...batch, activities: batch.activities.filter(activity => activity.source === 'campaign') },
    period: input.period,
    before: input.before,
    after: input.after,
  })
  const current = replay.after
  const scope = {
    workspaceId: batch.workspaceId,
    activitySource: replay.source,
    period: replay.period,
    timezone: replay.timezone,
    boundary: current.boundary,
    boundaryProvenance: provenance.after,
  }
  const totals = { records: current.total, mapped: current.mapped, unmapped: current.unmatched }
  const result = { synthetic: true as const, metric: 'planned_area_recorded_activity' as const, scope, totals }
  const invalid = (reason: 'scope_mismatch' | 'empty_plan' | 'duplicate_area' | 'area_not_in_boundary') =>
    ({ ...result, coverage: { status: 'invalid' as const, reason, numerator: null, denominator: null } })
  if (expected.workspaceId !== batch.workspaceId ||
    expected.datasetId !== current.boundary.datasetId ||
    expected.boundaryVersion !== current.boundary.boundaryVersion ||
    expected.boundaryChecksumSha256 !== provenance.after.checksumSha256 ||
    expected.from !== replay.period.from ||
    expected.toExclusive !== replay.period.toExclusive) return invalid('scope_mismatch')

  const areaIds = expected.areaIds
  if (areaIds === null) return { ...result, coverage: { status: 'unknown' as const, numerator: null, denominator: null } }
  if (areaIds.length === 0) return invalid('empty_plan')
  const planned = new Set(areaIds)
  if (planned.size !== areaIds.length) return invalid('duplicate_area')
  const areas = current.byArea.filter(area => planned.has(area.areaId))
    .map(area => ({ areaId: area.areaId, records: area.counts.campaign }))
  if (areas.length !== areaIds.length) return invalid('area_not_in_boundary')

  const plannedRecords = areas.reduce((total, area) => total + area.records, 0)
  return {
    ...result,
    coverage: {
      status: 'known' as const,
      numerator: areas.filter(area => area.records > 0).length,
      denominator: areas.length,
      areas,
      mappedOutsidePlan: current.mapped - plannedRecords,
    },
  }
}
