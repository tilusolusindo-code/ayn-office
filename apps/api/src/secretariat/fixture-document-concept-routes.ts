import { Hono } from 'hono'
import { accessIdentityAuth } from '../access/auth'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import type { QueryClient } from '../access/postgres-delegation'
import { fixtureConceptFacetKeys, searchFixtureDocumentConcepts } from './fixture-document-concepts'

const fixtureId = /^fixture-[a-z0-9-]{1,88}$/
const route = '/api/v1/fixtures/workspaces/:workspaceId/mandates/:mandateId/document-concepts'

type Label = { conceptId: string; taxonomyVersion: string; documentVersion: number; review: string }
type Row = { id: string | null; version: number | null; labels: Label[]; facets: unknown }

const findMetadata = `WITH actor AS (
  SELECT m.workspace_id,m.id
  FROM ayn_office.sessions s
  JOIN ayn_office.identities i ON i.subject=s.subject
  JOIN ayn_office.active_mandates m ON m.subject=i.subject
  WHERE s.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND m.workspace_id=$4 AND m.id=$5
    AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
    AND m.role IN ('owner','assistant') AND m.event_id IS NULL AND m.division_id IS NULL
)
SELECT d.id,d.version,coalesce((
  SELECT jsonb_agg(jsonb_build_object('conceptId',l.concept_id,'taxonomyVersion',l.taxonomy_version,
    'documentVersion',l.document_version,'review',l.review))
  FROM ayn_concept_fixture.labels l WHERE l.workspace_id=a.workspace_id AND l.document_id=d.id
),'[]'::jsonb) AS labels,
CASE WHEN $6::boolean THEN (
  SELECT jsonb_build_object('module',f.module,'division',f.division,'documentType',f.document_type,
    'classification',f.classification,'taxonomyVersion',f.taxonomy_version,
    'documentVersion',f.document_version,'review',f.review)
  FROM ayn_concept_fixture.document_facets f
  WHERE f.workspace_id=a.workspace_id AND f.document_id=d.id AND f.document_version=d.version
) ELSE NULL END AS facets
FROM actor a LEFT JOIN LATERAL (
  SELECT x.id,x.version FROM ayn_concept_fixture.document_mandates g
  JOIN ayn_concept_fixture.documents x ON x.workspace_id=g.workspace_id AND x.id=g.document_id
  WHERE g.workspace_id=a.workspace_id AND g.mandate_id=a.id
  ORDER BY x.id COLLATE "C" LIMIT 201
) d ON true`

/** In-process development fixture. Do not mount on a deployed Worker. */
export function documentConceptFixtureRoutes(verify: AccessVerifier, db: QueryClient) {
  const router = new Hono<AccessEnv>()
  const { session } = accessIdentityAuth(verify)
  router.onError((_error, c) => c.json({ error: { code: 'unavailable' } }, 503, { 'Cache-Control': 'no-store' }))
  router.get(route, async c => {
    c.header('Cache-Control', 'no-store')
    if (c.env.APP_MODE !== 'development') return c.json({ error: { code: 'not_found' } }, 404)
    const access = await session(c)
    if (!access) return c.json({ error: { code: 'unauthorized' } }, 401)
    const workspaceId = c.req.param('workspaceId')
    const mandateId = c.req.param('mandateId')
    if (!fixtureId.test(workspaceId) || !fixtureId.test(mandateId) || !fixtureId.test(access.identity.subject))
      return c.json({ error: { code: 'not_found' } }, 404)

    const query = new URL(c.req.url).searchParams
    const allowed = new Set<string>(['concept', 'includeNarrower', 'limit', ...fixtureConceptFacetKeys])
    if ([...query.keys()].some(key => !allowed.has(key))
      || query.size !== new Set(query.keys()).size)
      return c.json({ error: { code: 'invalid_request' } }, 400)
    const conceptId = query.get('concept') ?? ''
    const narrower = query.get('includeNarrower')
    const limit = query.get('limit')
    if ((narrower !== null && narrower !== 'true' && narrower !== 'false') ||
      (limit !== null && !/^(?:[1-9]|1[0-9]|20)$/.test(limit)))
      return c.json({ error: { code: 'invalid_request' } }, 400)

    const facets = Object.fromEntries(fixtureConceptFacetKeys.flatMap(key =>
      query.has(key) ? [[key, query.get(key)]] : []))
    const filtersPresent = Object.keys(facets).length > 0
    const scope = { subject: access.identity.subject, workspaceId, mandateId }
    const result = await searchFixtureDocumentConcepts({
      async readAuthorizedMetadata() {
        const rows = (await db.query<Row>(findMetadata, [
          access.idHash, scope.subject, access.identity.email, workspaceId, mandateId, filtersPresent ? 'true' : 'false',
        ])).rows
        if (!rows.length) return null
        return { scope, documents: rows.flatMap(row => row.id !== null && row.version !== null ? [{
          id: row.id, workspaceId, version: row.version, labels: row.labels, facets: row.facets,
        }] : []) }
      },
    }, scope, { conceptId, includeNarrower: narrower === 'true', limit: limit === null ? undefined : Number(limit), facets })
    if (result.status === 'ok') return c.json(result)
    const status = { invalid_request: 400, not_found: 404, unavailable: 503 } as const
    return c.json({ error: { code: result.status } }, status[result.status])
  })
  return router
}
