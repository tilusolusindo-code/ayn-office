import { z } from 'zod'

const taxonomy = {
  version: 'fixture-taxonomy-v1',
  review: 'fixture-reviewed',
  parents: {
    'pelaporan-organisasi': null,
    'pertanggungjawaban-keuangan': 'pelaporan-organisasi',
    'rekonsiliasi-kas': 'pertanggungjawaban-keuangan',
    'bukti-transfer': 'pertanggungjawaban-keuangan',
    'pelaporan-pora': 'pelaporan-organisasi',
    'laporan-kegiatan': 'pelaporan-pora',
    'korespondensi': null,
    'surat-masuk': 'korespondensi',
  },
} as const

// Closed fixture vocabulary. Division values are synthetic labels, never mandate IDs.
const facetFields = {
  module: z.enum(['secretariat', 'finance', 'pora']),
  division: z.enum(['fixture-division-secretariat', 'fixture-division-finance', 'fixture-division-pora']),
  documentType: z.enum(['correspondence', 'activity-report', 'transfer-evidence', 'reconciliation']),
  classification: z.enum(['office', 'confidential']),
}
export const fixtureConceptFacetKeys = ['module', 'division', 'documentType', 'classification'] as const
const facetFilter = z.strictObject(facetFields).partial()
const reviewedFacets = z.strictObject({
  ...facetFields,
  taxonomyVersion: z.literal(taxonomy.version),
  review: z.literal(taxonomy.review),
  documentVersion: z.int().min(1),
})
type FacetFilter = z.infer<typeof facetFilter>

type Concept = keyof typeof taxonomy.parents
type ActorScope = { subject: string; workspaceId: string; mandateId: string }
type FixtureLabels = {
  conceptId: string
  taxonomyVersion: string
  documentVersion: number
  review: string
}
type DocumentRef = {
  id: string
  workspaceId: string
  version: number
  labels: readonly FixtureLabels[]
  facets?: unknown
}
type Reader = {
  // Implementations must enforce authorization AND filter rows before returning a catalog.
  readAuthorizedMetadata(scope: ActorScope): Promise<{
    scope: ActorScope
    documents: readonly DocumentRef[]
  } | null>
}
type Query = { conceptId: string; includeNarrower: boolean; limit?: number; facets?: unknown }
type Match = { documentId: string; documentVersion: number; concept: Concept; relation: 'exact' | 'narrower'; distance: number }

const fixtureId = (value: string) => typeof value === 'string' && value.startsWith('fixture-')
  && value.length > 8 && value.length <= 96 && !/[^a-z0-9-]/.test(value)
const concept = (value: string): value is Concept => typeof value === 'string' && Object.hasOwn(taxonomy.parents, value)
const maxDocuments = 200

function relation(root: Concept, match: Concept, includeNarrower: boolean) {
  if (root === match) return 0
  if (!includeNarrower) return -1
  let parent: Concept | null = taxonomy.parents[match]
  for (let distance = 1; parent !== null && distance <= 2; distance += 1) {
    if (root === parent) return distance
    parent = taxonomy.parents[parent]
  }
  return -1
}

const compareText = (a: string, b: string) => a === b ? 0 : a < b ? -1 : 1
const compare = (a: Match, b: Match) => a.distance - b.distance
  || compareText(a.documentId, b.documentId) || compareText(a.concept, b.concept)

/**
 * Disposable fixture search: approved concept metadata only, not text extraction.
 * The authorization adapter supplies document references readable by the exact actor and mandate.
 * No runtime/route should use this synthetic taxonomy as its policy or access-control list.
 */
export async function searchFixtureDocumentConcepts(reader: Reader, scope: ActorScope, query: Query) {
  const limit = query.limit ?? 20
  const selectedFacets = facetFilter.safeParse(query.facets === undefined ? {} : query.facets)
  if (!fixtureId(scope.subject) || !fixtureId(scope.workspaceId) || !fixtureId(scope.mandateId)
    || !concept(query.conceptId) || typeof query.includeNarrower !== 'boolean'
    || !selectedFacets.success || !Number.isInteger(limit) || limit < 1 || limit > 20) return { status: 'invalid_request' } as const

  const catalog = await reader.readAuthorizedMetadata(scope)
  if (!catalog || catalog.scope.subject !== scope.subject || catalog.scope.workspaceId !== scope.workspaceId
    || catalog.scope.mandateId !== scope.mandateId) return { status: 'not_found' } as const

  // Do not silently use a subset or touch labels after a workspace/catalog partition mismatch.
  if (catalog.documents.length > maxDocuments
    || new Set(catalog.documents.map(({ id }) => id)).size !== catalog.documents.length
    || catalog.documents.some(document => !fixtureId(document.id) || document.workspaceId !== scope.workspaceId
      || !Number.isSafeInteger(document.version) || document.version < 1)) return { status: 'unavailable' } as const

  const filters: FacetFilter = selectedFacets.data
  const filtersPresent = fixtureConceptFacetKeys.some(key => filters[key] !== undefined)
  const matches: Match[] = []
  let unindexed = 0
  for (const document of catalog.documents) {
    if (filtersPresent) {
      const tags = reviewedFacets.safeParse(document.facets)
      if (!tags.success || tags.data.documentVersion !== document.version) {
        // An authorized document with no current reviewed tags might have matched.
        // Report incomplete coverage without exposing its ID or unreviewed metadata.
        unindexed += 1
        continue
      }
      if (fixtureConceptFacetKeys.some(key => filters[key] !== undefined && filters[key] !== tags.data[key])) continue
    }
    const labels = new Set<Concept>()
    for (const label of document.labels) {
      if (label.taxonomyVersion === taxonomy.version && label.review === taxonomy.review
        && label.documentVersion === document.version && concept(label.conceptId)) labels.add(label.conceptId)
    }
    if (!labels.size) unindexed += 1
    let best: Match | undefined
    for (const label of labels) {
      const distance = relation(query.conceptId, label, query.includeNarrower)
      if (distance === -1) continue
      const match: Match = {
        documentId: document.id, documentVersion: document.version, concept: label,
        relation: distance === 0 ? 'exact' : 'narrower', distance,
      }
      if (!best || compare(match, best) < 0) best = match
    }
    if (best) matches.push(best)
  }

  matches.sort(compare)
  return {
    status: 'ok', synthetic: true, taxonomyVersion: taxonomy.version,
    concept: query.conceptId, ...(filtersPresent ? { facets: filters } : {}), matchCount: matches.length, matches: matches.slice(0, limit),
    coverage: unindexed > 0 ? 'partial' : 'reviewed_fixture',
    unindexedDocumentCount: unindexed,
  } as const
}
