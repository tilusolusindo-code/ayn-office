import { z } from 'zod'

// Offline V3.1 foundation. Rectangles are only a synthetic adapter, not an
// importer for official polygons. Nothing here loads rows or confers access.
const key = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,95}$/)
const day = z.iso.date()
const coordinate = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])
const rectangle = z.tuple([coordinate, coordinate]).refine(
  ([[west, south], [east, north]]) => west < east && south < north,
  'Expected a non-wrapping southwest and northeast corner',
)
const source = z.enum(['pora', 'office_agenda', 'campaign'])
const location = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('recorded'), coordinates: coordinate, administrativeCode: key }),
  z.strictObject({
    kind: z.literal('missing'),
    reason: z.enum(['not_recorded', 'withheld']),
    // Known administrative evidence is independent of coordinate availability.
    // It cannot be used by the synthetic geometry classifier as a point.
    administrativeCode: key.optional(),
  }),
])
export const geographicActivityFixture = z.strictObject({
  synthetic: z.literal(true),
  workspaceId: key,
  datasetId: key,
  datasetVersion: key,
  activities: z.array(z.strictObject({
    id: key,
    source,
    occurredAt: z.iso.datetime({ offset: true }),
    location,
  })).max(10_000),
})
export const geographicBoundaryFixture = z.strictObject({
  synthetic: z.literal(true),
  workspaceId: key,
  datasetId: key,
  boundaryVersion: key,
  status: z.enum(['temporary', 'official_fixture']),
  crs: z.literal('EPSG:4326'),
  validFrom: day,
  validUntil: day.nullable(),
  areas: z.array(z.strictObject({
    id: key,
    rectangles: z.array(rectangle).min(1).max(16),
  })).min(1).max(64),
}).refine(({ validFrom, validUntil }) => validUntil === null || validFrom < validUntil, 'Invalid boundary validity interval')
const periodFixture = z.strictObject({ from: day, toExclusive: day })
  .refine(({ from, toExclusive }) => from < toExclusive, 'Expected a nonempty WIB period')

type Coordinate = z.infer<typeof coordinate>
type Boundary = z.infer<typeof geographicBoundaryFixture>
type Activity = z.infer<typeof geographicActivityFixture>['activities'][number]
type Period = z.infer<typeof periodFixture>
type Source = z.infer<typeof source>
type Unmapped = 'missing' | 'outside' | 'edge' | 'overlap'
type Assignment = { kind: 'area'; areaId: string } | { kind: Unmapped }
const counts = (): Record<Source, number> => ({ pora: 0, office_agenda: 0, campaign: 0 })

function assertUnique<T>(rows: T[], identify: (row: T) => string, label: string) {
  const ids = rows.map(identify)
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate ' + label)
}
function ordered<T extends { id: string }>(rows: readonly T[]) {
  return [...rows].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}
function classify(point: Coordinate, areas: Boundary['areas']): Assignment {
  const [x, y] = point
  let edge = false
  const interior: string[] = []
  for (const area of areas) {
    let inside = false
    let atEdge = false
    for (const [[west, south], [east, north]] of area.rectangles) {
      if (x < west || x > east || y < south || y > north) continue
      if (x > west && x < east && y > south && y < north) inside = true
      else atEdge = true
    }
    if (inside) interior.push(area.id)
    else if (atEdge) edge = true
  }
  // A point shared by areas is never resolved by input order.
  if (interior.length > 1) return { kind: 'overlap' }
  if (edge) return { kind: 'edge' }
  const areaId = interior[0]
  return areaId === undefined ? { kind: 'outside' } : { kind: 'area', areaId }
}
function projection(boundary: Boundary, activities: readonly Activity[], period: Period) {
  const byArea = ordered(boundary.areas).map(({ id }) => ({ areaId: id, counts: counts() }))
  const index = new Map(byArea.map(row => [row.areaId, row.counts]))
  const unmatched = { missing: 0, outside: 0, edge: 0, overlap: 0 }
  const assignments = new Map<string, Assignment>()
  const from = Date.parse(period.from + 'T00:00:00+07:00')
  const to = Date.parse(period.toExclusive + 'T00:00:00+07:00')
  for (const activity of activities) {
    const time = Date.parse(activity.occurredAt)
    if (!Number.isFinite(time)) throw new Error('Invalid activity timestamp')
    if (time < from || time >= to) continue
    const result = activity.location.kind === 'missing'
      ? { kind: 'missing' } as const : classify(activity.location.coordinates, boundary.areas)
    assignments.set(activity.source + ':' + activity.id, result)
    if (result.kind === 'area') {
      const area = index.get(result.areaId)
      if (!area) throw new Error('Projection area missing')
      area[activity.source]++
    } else unmatched[result.kind]++
  }
  return {
    assignments, byArea, unmatched,
    total: assignments.size,
    mapped: assignments.size - Object.values(unmatched).reduce((sum, n) => sum + n, 0),
  }
}

// Explicit counterfactual replay: either version can be applied to the same
// historical period. Dates of validity label the versions, not the source rows.
export function compareGeographicActivityFixtures(input: {
  batch: unknown
  before: unknown
  after: unknown
  period: unknown
}) {
  const batch = geographicActivityFixture.parse(input.batch)
  const before = geographicBoundaryFixture.parse(input.before)
  const after = geographicBoundaryFixture.parse(input.after)
  const period = periodFixture.parse(input.period)
  if (before.workspaceId !== batch.workspaceId || after.workspaceId !== batch.workspaceId) throw new Error('Workspace mismatch')
  if (before.datasetId === after.datasetId && before.boundaryVersion === after.boundaryVersion) throw new Error('Boundary versions must differ')
  assertUnique(batch.activities, row => row.source + ':' + row.id, 'source fact')
  assertUnique(before.areas, row => row.id, 'area')
  assertUnique(after.areas, row => row.id, 'area')
  const { assignments: oldAssignments, ...oldProjection } = projection(before, batch.activities, period)
  const { assignments: newAssignments, ...newProjection } = projection(after, batch.activities, period)
  const fromIds = new Set(oldProjection.byArea.map(row => row.areaId))
  const toIds = new Set(newProjection.byArea.map(row => row.areaId))
  const changed = { movedBetweenAreas: 0, gainedArea: 0, lostArea: 0, unmappedReasonChanged: 0 }
  for (const [id, former] of oldAssignments) {
    const next = newAssignments.get(id)
    if (!next) throw new Error('Source fact missing from replay')
    if (former.kind === 'area') {
      if (next.kind !== 'area') changed.lostArea++
      else if (former.areaId !== next.areaId) changed.movedBetweenAreas++
    } else if (next.kind === 'area') changed.gainedArea++
    else if (former.kind !== next.kind) changed.unmappedReasonChanged++
  }
  const provenance = ({ datasetId, boundaryVersion, status, crs, validFrom, validUntil }: Boundary) =>
    ({ datasetId, boundaryVersion, status, crs, validFrom, validUntil })
  return {
    synthetic: true as const, period, timezone: 'Asia/Jakarta' as const,
    source: { datasetId: batch.datasetId, datasetVersion: batch.datasetVersion },
    before: { boundary: provenance(before), ...oldProjection },
    after: { boundary: provenance(after), ...newProjection },
    addedAreaIds: [...toIds].filter(id => !fromIds.has(id)),
    removedAreaIds: [...fromIds].filter(id => !toIds.has(id)),
    changed,
  }
}
