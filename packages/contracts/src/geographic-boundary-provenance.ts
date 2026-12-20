import { z } from 'zod'
import { compareGeographicActivityFixtures, geographicBoundaryFixture } from './geographic-history'

// Internal offline gate: this path never accepts or certifies an official import.
const release = z.strictObject({
  origin: z.literal('synthetic_fixture'),
  releaseId: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,95}$/),
  releasedOn: z.iso.date(),
  attribution: z.string().trim().min(1).max(240),
  usage: z.literal('fixture_only'),
})
const packet = z.strictObject({
  boundary: geographicBoundaryFixture,
  release,
})
const envelope = packet.extend({
  checksumSha256: z.string().regex(/^[a-f0-9]{64}$/),
})

/**
 * SHA-256 of UTF-8 JSON in the parsed schema's field order, excluding the
 * checksum field. Array order is retained. This binds the manifest and the
 * rectangle fixture together; it is not a signature or publisher verification.
 */
export async function checksumGeographicBoundaryFixture(input: unknown) {
  const parsed = packet.parse(input)
  const { areas } = parsed.boundary
  if (new Set(areas.map(area => area.id)).size !== areas.length) throw new Error('Duplicate fixture area')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(parsed)))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Accepts a bounded synthetic package only, including when simulating an official boundary. */
export async function validateGeographicBoundaryProvenance(input: unknown) {
  const { checksumSha256, ...content } = envelope.parse(input)
  const computed = await checksumGeographicBoundaryFixture(content)
  if (computed !== checksumSha256) throw new Error('Fixture boundary checksum mismatch')
  return { ...content, checksumSha256, provenance: 'synthetic_fixture' as const, official: false as const }
}

/** Replay starts only after both synthetic packages satisfy the same provenance gate. */
export async function replayVerifiedGeographicBoundaryFixtures(input: {
  batch: unknown
  period: unknown
  before: unknown
  after: unknown
}) {
  const [before, after] = await Promise.all([
    validateGeographicBoundaryProvenance(input.before),
    validateGeographicBoundaryProvenance(input.after),
  ])
  const replay = compareGeographicActivityFixtures({
    batch: input.batch,
    period: input.period,
    before: before.boundary,
    after: after.boundary,
  })
  return {
    replay,
    provenance: {
      before: { release: before.release, checksumSha256: before.checksumSha256 },
      after: { release: after.release, checksumSha256: after.checksumSha256 },
    },
  }
}
