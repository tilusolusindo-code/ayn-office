import {delegationId} from '@ayn/contracts'
import {documentConceptTerms,nativeDocumentConceptPage,nativeDocumentConceptQuery} from '../../../../packages/contracts/src/native-document-concept'
import {documentConceptDistance} from '../../../../packages/contracts/src/document-concept-taxonomy'
import {Hono} from 'hono'
import {accessIdentityAuth,sessionId} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import {scopePostgres} from '../postgres/request-scope'

const taxonomy='governed-taxonomy-v1'
const route='/api/v1/workspaces/:workspaceId/mandates/:mandateId/document-concepts'
const pageSize=20
const maxCatalog=200

// Each grant row has already passed exact latest-version and native document RLS.
// Category and classification are the immutable native values, never inferred from tags or prose.
const query=`WITH actor AS MATERIALIZED (
  SELECT a.workspace_id,a.id FROM ayn_office.staging_actor() a
  JOIN ayn_office.identities i ON i.subject=a.subject
  WHERE a.workspace_id=$1 AND a.id=$2 AND i.email=$3
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
), eligible AS MATERIALIZED (
  SELECT d.workspace_id,d.id,d.version,d.category AS "documentType",d.confidentiality AS classification
  FROM actor a JOIN ayn_office.secretariat_concept_document_grants g ON g.workspace_id=a.workspace_id AND g.mandate_id=a.id
  JOIN ayn_office.secretariat_document_versions d
    ON d.workspace_id=g.workspace_id AND d.id=g.document_id AND d.version=g.document_version
  WHERE ($6::text IS NULL OR d.category=$6) AND ($7::text IS NULL OR d.confidentiality=$7)
  ORDER BY d.id COLLATE "C" LIMIT 201
), tagged AS MATERIALIZED (
  SELECT e.id,e.version,e."documentType",e.classification,f.module,f.division,
    hit.label AS "matchedConcept",
    ($8::text IS NULL OR hit.reviewed) AS term_reviewed
  FROM eligible e LEFT JOIN ayn_office.secretariat_concept_facets f
    ON f.workspace_id=e.workspace_id AND f.document_id=e.id AND f.document_version=e.version AND f.taxonomy_version=$4
  LEFT JOIN LATERAL (
    SELECT count(*)>0 AS reviewed,
      (array_agg(c.concept_id ORDER BY array_position(string_to_array($8::text, ','),c.concept_id))
        FILTER (WHERE c.concept_id=ANY(string_to_array($8::text, ','))))[1] AS label
    FROM ayn_office.secretariat_concept_labels c
    WHERE $8::text IS NOT NULL AND c.workspace_id=e.workspace_id
      AND c.document_id=e.id AND c.document_version=e.version
      AND c.taxonomy_version=$4 AND c.concept_id=ANY(string_to_array($11::text, ','))
  ) hit ON TRUE
), page AS (
  SELECT id,version::double precision AS version,"documentType",classification,module,division,"matchedConcept" FROM tagged
  WHERE module IS NOT NULL AND ($8::text IS NULL OR "matchedConcept" IS NOT NULL)
    AND ($5::text IS NULL OR module=$5) AND ($9::text IS NULL OR division=$9)
    AND ($10::text IS NULL OR id COLLATE "C">$10)
  ORDER BY id COLLATE "C" LIMIT 21
)
SELECT (SELECT count(*)::int FROM eligible) AS "catalogCount",
       (SELECT count(*)::int FROM tagged WHERE module IS NULL OR
         (($5::text IS NULL OR module=$5) AND ($9::text IS NULL OR division=$9) AND NOT term_reviewed)) AS "unreviewedCount",
       (SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY id COLLATE "C"),'[]') FROM page) AS entries
FROM actor`

/** Native SQL proposal entry point; caller mounts only in disposable local rehearsal.
 * Do not add this default-off route to deployed workers before reviewing proposal and release gates. */
export function nativeDocumentConceptRoutes(verify:AccessVerifier,db:QueryClient & TransactionClient) {
  const router=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  router.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,{'Cache-Control':'no-store'}))
  router.get(route,async c=>{
    c.header('Cache-Control','no-store')
    if(c.env.APP_MODE!=='development')return c.json({error:{code:'not_found'}},404)
    const access=await session(c)
    const token=sessionId(c)
    if(!access||!token)return c.json({error:{code:'unauthorized'}},401)
    const workspace=delegationId.safeParse(c.req.param('workspaceId'))
    const mandate=delegationId.safeParse(c.req.param('mandateId'))
    const params=new URL(c.req.url).searchParams
    if(!workspace.success||!mandate.success||params.size!==new Set(params.keys()).size)
      return c.json({error:{code:'invalid_request'}},400)
    const parsed=nativeDocumentConceptQuery.safeParse(Object.fromEntries(params))
    if(!parsed.success)return c.json({error:{code:'invalid_request'}},400)
    const {module,division,documentType,classification,concept,after,includeNarrower}=parsed.data
    const candidates=concept===undefined?null:documentConceptTerms.filter(label=>
      includeNarrower?documentConceptDistance(concept,label)>=0:label===concept).sort((a,b)=>
      documentConceptDistance(concept,a)-documentConceptDistance(concept,b)||(a<b?-1:a>b?1:0))
    const {rows:[row]}=await scopePostgres(db,access.identity.subject,token,mandate.data)
      .query<{catalogCount:number;unreviewedCount:number;entries:({id:string;matchedConcept:string|null}&Record<string,unknown>)[]}>(query,
        [workspace.data,mandate.data,access.identity.email,taxonomy,module??null,documentType??null,
          classification??null,candidates?.join(',')??null,division??null,after??null,documentConceptTerms.join(',')])
    if(!row)return c.json({error:{code:'not_found'}},404)
    if(row.catalogCount>maxCatalog)return c.json({error:{code:'unavailable'}},503)
    const reviewed=nativeDocumentConceptPage.safeParse({
      taxonomyVersion:taxonomy,coverage:row.unreviewedCount>0?'partial':'reviewed',
      unreviewedCount:row.unreviewedCount,entries:row.entries.slice(0,pageSize).map(({matchedConcept,...entry})=>({
        ...entry,...(includeNarrower?{match:{label:matchedConcept,relation:matchedConcept===concept?'exact':'narrower'}}:{}),
      })),
      next:row.entries.length>pageSize?row.entries[pageSize-1]!.id:null,
    })
    if(!reviewed.success)return c.json({error:{code:'unavailable'}},503)
    return c.json(reviewed.data)
  })
  return router
}
