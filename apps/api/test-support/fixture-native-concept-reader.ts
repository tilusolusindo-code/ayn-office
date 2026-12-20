import type {AccessIdentity} from '../src/access/identity'
import type {QueryClient,TransactionClient} from '../src/access/postgres-delegation'
import {scopePostgres} from '../src/postgres/request-scope'
import {searchFixtureDocumentConcepts} from '../src/secretariat/fixture-document-concepts'

type Access={identity:AccessIdentity;sessionToken:string;workspaceId:string;mandateId:string}
type Row={
  document_id:string|null
  version_text:string|null
  labels:{conceptId:string;taxonomyVersion:string;review:string}[]
}

const visibleConceptMetadata=`WITH actor AS (
  SELECT a.workspace_id,a.id FROM ayn_office.staging_actor() a
  JOIN ayn_office.identities i ON i.subject=a.subject
  WHERE a.workspace_id=$1 AND a.id=$2 AND i.email=$3
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
), granted AS MATERIALIZED (
  SELECT g.workspace_id,g.document_id,g.document_version
  FROM actor a JOIN ayn_office.secretariat_concept_document_grants g ON g.workspace_id=a.workspace_id AND g.mandate_id=a.id
  ORDER BY g.document_id COLLATE "C",g.document_version LIMIT 201
)
SELECT g.document_id,g.document_version::text AS version_text,COALESCE((
  SELECT jsonb_agg(jsonb_build_object('conceptId',l.concept_id,'taxonomyVersion',l.taxonomy_version,'review','fixture-reviewed')
    ORDER BY l.concept_id COLLATE "C")
  FROM ayn_office.secretariat_concept_labels l
  WHERE l.workspace_id=g.workspace_id AND l.document_id=g.document_id AND l.document_version=g.document_version
    AND l.taxonomy_version='fixture-taxonomy-v1'
),'[]'::jsonb) AS labels
FROM actor a LEFT JOIN granted g ON g.workspace_id=a.workspace_id`

/** Test-only adapter for the unpromoted SQL proposal. The runtime role sees only
 * RLS-projected version IDs and labels, never document text, files or review identities. */
export function evaluateNativeConceptFixture(db:QueryClient & TransactionClient,access:Access,
  query:{conceptId:string;includeNarrower:boolean;limit?:number}) {
  const {identity,sessionToken,workspaceId,mandateId}=access
  const scope={subject:identity.subject,workspaceId,mandateId}
  const scopedDb=scopePostgres(db,scope.subject,sessionToken,mandateId)
  return searchFixtureDocumentConcepts({
    async readAuthorizedMetadata() {
      const {rows}=await scopedDb.query<Row>(visibleConceptMetadata,[workspaceId,mandateId,identity.email])
      if(!rows.length)return null
      return {scope,documents:rows.flatMap(row=>{
        if(row.document_id===null||row.version_text===null)return []
        const version=Number(row.version_text)
        return [{id:row.document_id,workspaceId,version,labels:row.labels.map(label=>({...label,documentVersion:version}))}]
      })}
    },
  },scope,query)
}
