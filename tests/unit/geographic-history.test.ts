import { describe, expect, it } from 'vitest'
import { compareGeographicActivityFixtures } from '../../packages/contracts/src/geographic-history'
import { poraLocations, poraRegions } from '../../packages/contracts/src/pora-gis'

function fixture() {
  const oldBounds = { id: 'north', rectangles: [poraRegions.north.bounds] }
  const south = { id: 'south', rectangles: [poraRegions.south.bounds] }
  const base = { synthetic: true, workspaceId: 'ayn-fixture', datasetId: 'fixture-areas', crs: 'EPSG:4326' }
  const movedNorth = { id: 'north', rectangles: [[[107.50, -6.92], [107.54, -6.87]]] }
  const newEast = { id: 'east', rectangles: [[[107.54, -6.92], [107.58, -6.87]]] }
  const activity = (id: string, source: string, coordinates: readonly [number, number], occurredAt = '2026-06-01T13:00:00+07:00') =>
    ({ id, source, occurredAt, location: { kind: 'recorded', coordinates, administrativeCode: 'fixture-admin' } })
  return {
    batch: { synthetic: true, workspaceId: 'ayn-fixture', datasetId: 'fixture-activities', datasetVersion: '1', activities: [
      activity('moves', 'pora', poraLocations['arena-utara'].coordinates),
      activity('persists', 'office_agenda', poraLocations['balai-utara'].coordinates, '2025-12-31T17:00:00Z'),
      activity('vertical-edge', 'campaign', [107.54, -6.90]),
      activity('outside', 'campaign', [106.99, -6.90]),
      activity('excluded', 'pora', [107.56, -6.90], '2027-01-01T00:00:00+07:00'),
      activity('second-year', 'campaign', poraLocations['taman-selatan'].coordinates, '2027-12-31T16:59:59Z'),
      { id: 'missing', source: 'pora', occurredAt: '2026-02-01T09:00:00+07:00', location: { kind: 'missing', reason: 'not_recorded' } },
    ] },
    before: { ...base, boundaryVersion: 'draft', status: 'temporary', validFrom: '2026-01-01', validUntil: '2028-01-01', areas: [oldBounds, south] },
    after: { ...base, boundaryVersion: 'split-fixture', status: 'official_fixture', validFrom: '2028-01-01', validUntil: null, areas: [newEast, south, movedNorth] },
    period: { from: '2026-01-01', toExclusive: '2027-01-01' },
  }
}
function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.values(o).forEach(deepFreeze)
    Object.freeze(o)
  }
  return o
}
describe('V3.1 geographic replay (synthetic only)', () => {
  it('applies a newer split to unchanged old facts and returns versioned deltas and zero-count areas', () => {
    const i = deepFreeze(fixture())
    const oldJson = JSON.stringify(i)
    const result = compareGeographicActivityFixtures(i)
    expect(result).toEqual(compareGeographicActivityFixtures(i))
    expect(JSON.stringify(i)).toBe(oldJson)
    expect(result).toMatchObject({
      source: { datasetId: 'fixture-activities', datasetVersion: '1' }, timezone: 'Asia/Jakarta',
      before: { boundary: { boundaryVersion: 'draft', status: 'temporary' }, total: 5, mapped: 3, unmatched: { missing: 1, outside: 1, edge: 0, overlap: 0 } },
      after: { boundary: { boundaryVersion: 'split-fixture', status: 'official_fixture' }, total: 5, mapped: 2, unmatched: { missing: 1, outside: 1, edge: 1, overlap: 0 } },
      changed: { movedBetweenAreas: 1, lostArea: 1, gainedArea: 0, unmappedReasonChanged: 0 }, addedAreaIds: ['east'], removedAreaIds: [],
    })
    expect(result.after.byArea).toEqual([
      { areaId: 'east', counts: { pora: 1, office_agenda: 0, campaign: 0 } },
      { areaId: 'north', counts: { pora: 0, office_agenda: 1, campaign: 0 } },
      { areaId: 'south', counts: { pora: 0, office_agenda: 0, campaign: 0 } },
    ])
    expect(JSON.stringify(result)).not.toContain('fixture-admin')
  })
  it('reconciles two years and uses the WIB midnight-inclusive/exclusive interval', () => {
    const i = fixture()
    const all = compareGeographicActivityFixtures({ ...i, period: { from: '2026-01-01', toExclusive: '2028-01-01' } })
    const next = compareGeographicActivityFixtures({ ...i, period: { from: '2027-01-01', toExclusive: '2028-01-01' } })
    expect(all.after.total).toBe(7)
    expect(next.after.total).toBe(2)
    expect(next.after.byArea.find(a => a.areaId === 'south')?.counts.campaign).toBe(1)
    expect(next.after.byArea.find(a => a.areaId === 'east')?.counts.pora).toBe(1)
  })
  it('reports overlaps without resolving by order; supports inverse comparison of added/removed areas', () => {
    const i = fixture()
    const overlapping = { id: 'overlap-zone', rectangles: [poraRegions.north.bounds] }
    const reversed = compareGeographicActivityFixtures({ ...i, after: i.before, before: { ...i.after, areas: [...i.after.areas, overlapping] } })
    expect(reversed.before.unmatched.overlap).toBe(2)
    expect(reversed.removedAreaIds).toEqual(['east', 'overlap-zone'])
    const permuted = { ...i.after, areas: [...i.after.areas].reverse() }
    expect(compareGeographicActivityFixtures({ ...i, after: permuted })).toEqual(compareGeographicActivityFixtures(i))
  })
  it('rejects real-looking input, cross-workspace comparisons and fields outside the fixture contract', () => {
    const i = fixture()
    expect(() => compareGeographicActivityFixtures({ ...i, after: { ...i.after, synthetic: false } })).toThrow()
    expect(() => compareGeographicActivityFixtures({ ...i, after: { ...i.after, workspaceId: 'another' } })).toThrow('Workspace mismatch')
    expect(() => compareGeographicActivityFixtures({ ...i, batch: { ...i.batch, actualVoterData: [] } })).toThrow()
    expect(() => compareGeographicActivityFixtures({ ...i, after: { ...i.after, crs: 'EPSG:3857' } })).toThrow()
  })
  it('rejects duplicate facts/areas, inverted bounds and invalid periods', () => {
    const i = fixture()
    expect(() => compareGeographicActivityFixtures({ ...i, batch: { ...i.batch, activities: i.batch.activities.concat(i.batch.activities.slice(0, 1)) } })).toThrow('Duplicate source fact')
    expect(() => compareGeographicActivityFixtures({ ...i, after: { ...i.after, areas: i.after.areas.concat(i.after.areas.slice(0, 1)) } })).toThrow('Duplicate area')
    expect(() => compareGeographicActivityFixtures({ ...i, after: { ...i.after, areas: [{ id: 'bad', rectangles: [[[107.60, -6.87], [107.58, -6.98]]] }] } })).toThrow()
    expect(() => compareGeographicActivityFixtures({ ...i, period: { from: '2026-02-31', toExclusive: '2027-01-01' } })).toThrow()
    expect(() => compareGeographicActivityFixtures({ ...i, period: { from: '2026-01-01', toExclusive: '2026-01-01' } })).toThrow()
    expect(() => compareGeographicActivityFixtures({ ...i, after: i.before })).toThrow('Boundary versions must differ')
  })
})
