import { describe, expect, it } from 'vitest'
import { checksumGeographicBoundaryFixture } from '../../packages/contracts/src/geographic-boundary-provenance'
import { calculateGeographicFixtureCoverage } from '../../packages/contracts/src/geographic-fixture-coverage'

async function fixture() {
  const areas = [
    { id: 'planned-positive', rectangles: [[[1, 1], [3, 3]]] },
    { id: 'planned-zero', rectangles: [[[4, 4], [6, 6]]] },
    { id: 'not-planned', rectangles: [[[7, 7], [9, 9]]] },
    { id: 'overlap', rectangles: [[[2.5, 2.5], [3.5, 3.5]]] },
  ]
  const release = {
    origin: 'synthetic_fixture', releaseId: 'release-v1', releasedOn: '2026-01-01',
    attribution: 'AYN Office synthetic test fixture', usage: 'fixture_only',
  }
  const older = {
    release,
    boundary: {
      synthetic: true, workspaceId: 'fixture-office', datasetId: 'fixture-areas',
      boundaryVersion: 'v1', status: 'temporary', crs: 'EPSG:4326',
      validFrom: '2026-01-01', validUntil: '2026-02-01', areas,
    },
  }
  const newer = {
    release,
    boundary: { ...older.boundary, boundaryVersion: 'v2', validFrom: '2026-02-01', validUntil: null },
  }
  const after = { ...newer, checksumSha256: await checksumGeographicBoundaryFixture(newer) }
  const row = (id: string, coordinates: [number, number], source = 'campaign', occurredAt = '2026-02-01T00:00:00+07:00') =>
    ({ id, source, occurredAt, location: { kind: 'recorded', coordinates, administrativeCode: 'fixture-code' } })
  const period = { from: '2026-02-01', toExclusive: '2026-02-02' }
  return {
    before: { ...older, checksumSha256: await checksumGeographicBoundaryFixture(older) },
    after,
    period,
    batch: {
      synthetic: true, workspaceId: 'fixture-office', datasetId: 'fixture-activities', datasetVersion: 'v1',
      activities: [
        row('included', [2, 2]), row('not-planned', [8, 8]),
        row('outside', [10, 10]), row('edge', [1, 2]), row('overlap', [2.75, 2.75]),
        { id: 'missing', source: 'campaign', occurredAt: '2026-02-01T12:00:00+07:00', location: { kind: 'missing', reason: 'withheld' } },
        row('agenda', [5, 5], 'office_agenda'), row('end-exclusive', [5, 5], 'campaign', '2026-02-02T00:00:00+07:00'),
      ],
    },
    plan: {
      synthetic: true, workspaceId: 'fixture-office', datasetId: 'fixture-areas',
      boundaryVersion: 'v2', boundaryChecksumSha256: after.checksumSha256, ...period,
      areaIds: ['planned-positive', 'planned-zero'],
    },
  }
}

describe('synthetic planned-area records', () => {
  it('keeps zero-record areas, separates out-of-plan and unmapped records, and excludes other sources and periods', async () => {
    const input = await fixture()
    const result = await calculateGeographicFixtureCoverage(input)
    expect(result).toMatchObject({
      synthetic: true, metric: 'planned_area_recorded_activity',
      scope: { workspaceId: 'fixture-office', period: input.period, boundary: { boundaryVersion: 'v2' },
        boundaryProvenance: { checksumSha256: input.after.checksumSha256 } },
      totals: { records: 6, mapped: 2, unmapped: { missing: 1, outside: 1, edge: 1, overlap: 1 } },
      coverage: { status: 'known', numerator: 1, denominator: 2, mappedOutsidePlan: 1,
        areas: [{ areaId: 'planned-positive', records: 1 }, { areaId: 'planned-zero', records: 0 }] },
    })
    expect(JSON.stringify(result)).not.toMatch(/coordinates|fixture-code|included/)
  })

  it('does not use an absent, empty, duplicate or unmatched plan as a denominator', async () => {
    const input = await fixture()
    for (const [areaIds, status, reason] of [
      [null, 'unknown', undefined],
      [[], 'invalid', 'empty_plan'],
      [['planned-zero', 'planned-zero'], 'invalid', 'duplicate_area'],
      [['not-an-area'], 'invalid', 'area_not_in_boundary'],
    ] as const) {
      const { coverage } = await calculateGeographicFixtureCoverage({
        ...input, plan: { ...input.plan, areaIds },
      })
      expect(coverage).toEqual({ status, ...(reason ? { reason } : {}), numerator: null, denominator: null })
    }
  })

  it('requires an unchanged verified boundary envelope and a plan pinned to this exact scope', async () => {
    const input = await fixture()
    for (const mismatch of [
      { workspaceId: 'another-workspace' }, { boundaryVersion: 'v1' },
      { boundaryChecksumSha256: 'a'.repeat(64) }, { from: '2026-02-02' },
    ]) {
      expect((await calculateGeographicFixtureCoverage({ ...input, plan: { ...input.plan, ...mismatch } })).coverage)
        .toEqual({ status: 'invalid', reason: 'scope_mismatch', numerator: null, denominator: null })
    }
    await expect(calculateGeographicFixtureCoverage({
      ...input, after: { ...input.after, checksumSha256: 'a'.repeat(64) },
    })).rejects.toThrow('checksum mismatch')
    await expect(calculateGeographicFixtureCoverage({
      ...input, batch: { ...input.batch, synthetic: false },
    })).rejects.toThrow()
  })
})
