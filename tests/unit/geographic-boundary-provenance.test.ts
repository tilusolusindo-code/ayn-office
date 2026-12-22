import { describe, expect, it } from 'vitest'
import { checksumGeographicBoundaryFixture, replayVerifiedGeographicBoundaryFixtures, validateGeographicBoundaryProvenance } from '../../packages/contracts/src/geographic-boundary-provenance'

const fixture = () => ({
  boundary: {
    synthetic: true,
    workspaceId: 'fixture-office',
    datasetId: 'fixture-areas',
    boundaryVersion: 'split-v1',
    status: 'official_fixture',
    crs: 'EPSG:4326',
    validFrom: '2028-01-01',
    validUntil: '2029-01-01',
    areas: [{ id: 'east', rectangles: [[[107.54, -6.92], [107.58, -6.87]]] }],
  },
  release: {
    origin: 'synthetic_fixture',
    releaseId: 'fixtures-2027-12',
    releasedOn: '2027-12-31',
    attribution: 'AYN Office synthetic test fixture',
    usage: 'fixture_only',
  },
})

describe('offline geographic boundary provenance', () => {
  it('validates release, scope and geometry without certifying fixture as official', async () => {
    const input = fixture()
    const checksumSha256 = await checksumGeographicBoundaryFixture(input)
    expect(checksumSha256).toMatch(/^[a-f0-9]{64}$/)
    expect(await validateGeographicBoundaryProvenance({ ...input, checksumSha256 })).toEqual({
      ...input, checksumSha256, provenance: 'synthetic_fixture', official: false,
    })
    expect(await checksumGeographicBoundaryFixture({ release: input.release, boundary: input.boundary })).toBe(checksumSha256)
  })

  it('rejects missing attribution, a real source, or an official claim outside the fixture schema', async () => {
    const input = fixture()
    const checksumSha256 = await checksumGeographicBoundaryFixture(input)
    await expect(validateGeographicBoundaryProvenance({ boundary: input.boundary, checksumSha256 })).rejects.toThrow()
    await expect(validateGeographicBoundaryProvenance({
      ...input, release: { ...input.release, attribution: ' ' }, checksumSha256,
    })).rejects.toThrow()
    await expect(validateGeographicBoundaryProvenance({
      ...input, release: { ...input.release, origin: 'official' }, checksumSha256,
    })).rejects.toThrow()
    await expect(validateGeographicBoundaryProvenance({
      ...input, boundary: { ...input.boundary, synthetic: false }, checksumSha256,
    })).rejects.toThrow()
    await expect(validateGeographicBoundaryProvenance({ ...input, official: true, checksumSha256 })).rejects.toThrow()
  })

  it('fails on invalid validity, CRS, geometry, and duplicate area IDs', async () => {
    const input = fixture()
    for (const boundary of [
      { ...input.boundary, validUntil: '2027-12-31' },
      { ...input.boundary, crs: 'EPSG:3857' },
      { ...input.boundary, areas: [{ id: 'east', rectangles: [[[107.58, -6.87], [107.54, -6.92]]] }] },
      { ...input.boundary, areas: [...input.boundary.areas, ...input.boundary.areas] },
    ]) {
      await expect(checksumGeographicBoundaryFixture({ ...input, boundary })).rejects.toThrow()
    }
  })

  it('binds the release and boundary content to the declared checksum', async () => {
    const input = fixture()
    const checksumSha256 = await checksumGeographicBoundaryFixture(input)
    for (const candidate of [
      { ...input, release: { ...input.release, releaseId: 'another-release' } },
      { ...input, boundary: { ...input.boundary, areas: [{ id: 'east', rectangles: [[[107.54, -6.92], [107.59, -6.87]]] }] } },
    ]) {
      await expect(validateGeographicBoundaryProvenance({ ...candidate, checksumSha256 })).rejects.toThrow('checksum mismatch')
    }
    await expect(validateGeographicBoundaryProvenance({ ...input, checksumSha256: 'abc' })).rejects.toThrow()
  })

  it('requires verified before and after packages before replaying and retains both provenance records', async () => {
    const old = fixture()
    const replacement = {
      ...old,
      boundary: { ...old.boundary, boundaryVersion: 'split-v2', validFrom: '2029-01-01', validUntil: '2030-01-01' },
      release: { ...old.release, releaseId: 'fixtures-2028-12', releasedOn: '2028-12-31' },
    }
    const before = { ...old, checksumSha256: await checksumGeographicBoundaryFixture(old) }
    const after = { ...replacement, checksumSha256: await checksumGeographicBoundaryFixture(replacement) }
    const request = {
      before, after,
      batch: { synthetic: true, workspaceId: 'fixture-office', datasetId: 'fixture-activities', datasetVersion: 'v1', activities: [] },
      period: { from: '2028-01-01', toExclusive: '2028-02-01' },
    }
    expect(await replayVerifiedGeographicBoundaryFixtures(request)).toMatchObject({
      replay: { synthetic: true, before: { total: 0 }, after: { total: 0 } },
      provenance: {
        before: { release: before.release, checksumSha256: before.checksumSha256 },
        after: { release: after.release, checksumSha256: after.checksumSha256 },
      },
    })
    for (const side of ['before', 'after'] as const) {
      // A null batch would fail in the replay parser; the checksum error must take precedence.
      await expect(replayVerifiedGeographicBoundaryFixtures({
        ...request, batch: null, [side]: { ...request[side], checksumSha256: 'a'.repeat(64) },
      })).rejects.toThrow('checksum mismatch')
    }
  })

})
