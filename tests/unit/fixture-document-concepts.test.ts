import { expect, it, vi } from 'vitest'
import { searchFixtureDocumentConcepts } from '../../apps/api/src/secretariat/fixture-document-concepts'

const scope = { subject: 'fixture-owner', workspaceId: 'fixture-office', mandateId: 'fixture-mandate' }
const label = (conceptId: string, documentVersion = 2, taxonomyVersion = 'fixture-taxonomy-v1', review = 'fixture-reviewed') => ({
  conceptId, documentVersion, taxonomyVersion, review,
})
const doc = (id: string, ...labels: ReturnType<typeof label>[]) => ({
  id: 'fixture-' + id, workspaceId: scope.workspaceId, version: 2, labels,
})
const query = { conceptId: 'pertanggungjawaban-keuangan', includeNarrower: true }

it('retrieves from reviewed category relationships, with exact matches first and concept evidence, not text or synonyms', async () => {
  const refs = [
    doc('opaque-z', label('bukti-transfer'), label('bukti-transfer')),
    { ...doc('opaque-a', label('pertanggungjawaban-keuangan')), title: 'Judul bebas', text: 'Never return this field' },
    doc('paper-r', label('laporan-kegiatan')),
    doc('record-1', label('rekonsiliasi-kas'), label('bukti-transfer')),
  ]
  const reader = { readAuthorizedMetadata: vi.fn(async () => ({ scope, documents: refs })) }
  const result = await searchFixtureDocumentConcepts(reader, scope, { ...query, limit: 2 })
  expect(reader.readAuthorizedMetadata).toHaveBeenCalledWith(scope)
  expect(result).toEqual({ status: 'ok', synthetic: true, taxonomyVersion: 'fixture-taxonomy-v1',
    concept: query.conceptId, matchCount: 3, coverage: 'reviewed_fixture', unindexedDocumentCount: 0,
    matches: [
      { documentId: 'fixture-opaque-a', documentVersion: 2, concept: query.conceptId, relation: 'exact', distance: 0 },
      { documentId: 'fixture-opaque-z', documentVersion: 2, concept: 'bukti-transfer', relation: 'narrower', distance: 1 },
    ],
  })
  expect(await searchFixtureDocumentConcepts(reader, scope, { ...query, includeNarrower: false })).toMatchObject({ matchCount: 1 })
  expect(await searchFixtureDocumentConcepts(reader, scope, { ...query, conceptId: 'pelaporan-organisasi' })).toMatchObject({ matchCount: 4,
    matches: expect.arrayContaining([expect.objectContaining({ documentId: 'fixture-paper-r', distance: 2 })]),
  })
  expect(await searchFixtureDocumentConcepts(reader, scope, { ...query, conceptId: 'transfer' })).toEqual({ status: 'invalid_request' })
})

it('does not interpret stale, unreviewed or unknown labels as definitive no matches', async () => {
  const reader = { readAuthorizedMetadata: async () => ({ scope, documents: [
    doc('old-document-label', label('bukti-transfer', 1)),
    doc('old-taxonomy-label', label('bukti-transfer', 2, 'fixture-taxonomy-previous')),
    doc('label-draft', label('bukti-transfer', 2, 'fixture-taxonomy-v1', 'draft')),
    doc('unknown-label', label('not-reviewed-concept')),
    doc('missing-label'), doc('authorized-but-unrelated', label('surat-masuk')),
  ] }) }
  expect(await searchFixtureDocumentConcepts(reader, scope, query)).toMatchObject({
    status: 'ok', matchCount: 0, matches: [], coverage: 'partial', unindexedDocumentCount: 5,
  })
})

it('requires the exact authorized actor, workspace, and mandate before reading labels', async () => {
  const forbidden = { ...doc('foreign', label('bukti-transfer')), get labels(): ReturnType<typeof label>[] { throw new Error('must not inspect unauthorized labels') } }
  for (const invalidScope of [
    { ...scope, subject: 'fixture-other' }, { ...scope, mandateId: 'fixture-other' }, { ...scope, workspaceId: 'fixture-other' },
  ]) {
    const reader = { readAuthorizedMetadata: async () => ({ scope: invalidScope, documents: [forbidden] }) }
    expect(await searchFixtureDocumentConcepts(reader, scope, query)).toEqual({ status: 'not_found' })
  }
  expect(await searchFixtureDocumentConcepts({ readAuthorizedMetadata: async () => null }, scope, query)).toEqual({ status: 'not_found' })
  const foreignDocument = Object.defineProperty({ id: 'fixture-other', workspaceId: 'fixture-other', version: 2 }, 'labels',
    { get: () => { throw new Error('must not inspect cross-workspace labels') } }) as ReturnType<typeof doc>
  expect(await searchFixtureDocumentConcepts({
    readAuthorizedMetadata: async () => ({ scope, documents: [foreignDocument] }),
  }, scope, query)).toEqual({ status: 'unavailable' })
})

it('rejects ambiguous or oversized authorization catalogs without partial totals', async () => {
  const repeated = doc('duplicate', label('bukti-transfer'))
  for (const documents of [[repeated, repeated], Array.from({ length: 201 }, (_, i) => doc('number-' + i))]) {
    expect(await searchFixtureDocumentConcepts({ readAuthorizedMetadata: async () => ({ scope, documents }) }, scope, query))
      .toEqual({ status: 'unavailable' })
  }
})

it('filters by all reviewed current facets and withholds stale or pending facet tags', async () => {
  const approved = {
    module: 'finance', division: 'fixture-division-finance', documentType: 'transfer-evidence',
    classification: 'office', documentVersion: 2, taxonomyVersion: 'fixture-taxonomy-v1',
    review: 'fixture-reviewed',
  }
  const tags = (id: string, facets: unknown) => ({ ...doc(id, label('bukti-transfer')), facets })
  const reader = { readAuthorizedMetadata: vi.fn(async () => ({ scope, documents: [
    tags('eligible', approved),
    tags('wrong-module', { ...approved, module: 'pora' }),
    tags('wrong-division', { ...approved, division: 'fixture-division-pora' }),
    tags('wrong-type', { ...approved, documentType: 'reconciliation' }),
    tags('wrong-classification', { ...approved, classification: 'confidential' }),
    tags('stale', { ...approved, documentVersion: 1 }),
    tags('pending', { ...approved, review: 'fixture-pending' }),
    tags('unreviewed-taxonomy', { ...approved, taxonomyVersion: 'fixture-taxonomy-v2' }),
    tags('unknown-division', { ...approved, division: 'unregistered-division' }),
    tags('missing', null),
  ] })) }
  const facets = { module: 'finance', division: 'fixture-division-finance',
    documentType: 'transfer-evidence', classification: 'office' }
  expect(await searchFixtureDocumentConcepts(reader, scope, { ...query, facets })).toEqual({
    status: 'ok', synthetic: true, taxonomyVersion: 'fixture-taxonomy-v1', concept: query.conceptId,
    facets, matchCount: 1, coverage: 'partial', unindexedDocumentCount: 5,
    matches: [{ documentId: 'fixture-eligible', documentVersion: 2, concept: 'bukti-transfer', relation: 'narrower', distance: 1 }],
  })
  reader.readAuthorizedMetadata.mockClear()
  for (const invalid of [{ classification: 'secret' }, { division: '' }, { body: 'private' }, null]) {
    expect(await searchFixtureDocumentConcepts(reader, scope, { ...query, facets: invalid }))
      .toEqual({ status: 'invalid_request' })
  }
  expect(reader.readAuthorizedMetadata).not.toHaveBeenCalled()
})
