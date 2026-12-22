import {annualExecutiveReportQuery,annualExecutiveReportResponse} from '../../../../packages/contracts/src/annual-executive-report'
import type {AccessIdentity} from '../access/identity'
import type {QueryClient} from '../access/postgres-delegation'
import {postgresAgendaActor} from '../agenda/postgres-agenda'
import {readAnnualExecutiveReportFixture} from './annual-executive-report-read'

const validKey=(id:string)=>/^fixture-[a-z0-9-]{1,60}$/.test(id)
const validTime=(ms:number)=>Number.isSafeInteger(ms)&&ms>=946684800000&&ms<4102444800000
const iso=(ms:number)=>new Date(ms).toISOString()

/** No Worker mount or scheduler. Clock, verified identity and session hash come from the fixture operator.
 * Reviewer and finalizer must be the same active owner but distinct from the draft author.
 * Returning a draft does not modify it; a new version requires a new artifact ID. */
export function annualExecutiveArtifactsFixture(
  db:QueryClient,identity:AccessIdentity,idHash:string,workspace:string,now:()=>number,
) {
  const scope=[idHash,identity.subject,identity.email,workspace]
  const idOkay=(id:string)=>validKey(id)&&validKey(workspace)
  return {
    async draft(artifactId:string,input:unknown) {
      const at=now()
      const query=annualExecutiveReportQuery.safeParse(input)
      if(!idOkay(artifactId)||!query.success||!validTime(at))return false
      const payload=await readAnnualExecutiveReportFixture(db,identity,idHash,workspace,query.data,at)
      if(!payload||payload.state==='no_publications')return false
      const validated=annualExecutiveReportResponse.parse(payload)
      const {rows}=await db.query(postgresAgendaActor+`
        INSERT INTO ayn_analytics_rehearsal.annual_drafts
          (workspace_id,artifact_id,year,metric_version,creator,created_at_ms,payload)
        SELECT $4,$5,$6,$7,actor.subject,$8,$9::jsonb FROM actor
        ON CONFLICT DO NOTHING RETURNING artifact_id
      `,[...scope,artifactId,validated.year,validated.metricVersion,at,JSON.stringify(validated)])
      return rows.length===1
    },
    async review(artifactId:string,decision:'approve'|'return') {
      const at=now()
      if(!idOkay(artifactId)||!validTime(at)||(decision!=='approve'&&decision!=='return'))return false
      const {rows}=await db.query(postgresAgendaActor+`
        INSERT INTO ayn_analytics_rehearsal.annual_reviews (workspace_id,artifact_id,reviewer,decision,reviewed_at_ms)
        SELECT d.workspace_id,d.artifact_id,actor.subject,$6,$7
        FROM actor JOIN ayn_analytics_rehearsal.annual_drafts d ON d.workspace_id=$4 AND d.artifact_id=$5
        WHERE actor.principal AND actor.subject<>d.creator AND d.created_at_ms<=$7
        ON CONFLICT DO NOTHING RETURNING artifact_id
      `,[...scope,artifactId,decision,at])
      return rows.length===1
    },
    async finalize(artifactId:string) {
      const at=now()
      if(!idOkay(artifactId)||!validTime(at))return false
      const {rows}=await db.query(postgresAgendaActor+`
        INSERT INTO ayn_analytics_rehearsal.annual_finals (workspace_id,artifact_id,year,metric_version,reviewer,finalized_at_ms)
        SELECT d.workspace_id,d.artifact_id,d.year,d.metric_version,r.reviewer,$6
        FROM actor JOIN ayn_analytics_rehearsal.annual_drafts d ON d.workspace_id=$4 AND d.artifact_id=$5
        JOIN ayn_analytics_rehearsal.annual_reviews r USING (workspace_id,artifact_id)
        WHERE actor.principal AND r.reviewer=actor.subject AND r.reviewer<>d.creator AND r.decision='approve'
          AND r.reviewed_at_ms BETWEEN d.created_at_ms AND $6
          AND d.payload->>'state'='ready_for_review'
          AND (d.payload#>>'{annual,expectedDays}')::int IN (365,366)
          AND (d.payload#>>'{annual,publishedDays}')::int=(d.payload#>>'{annual,expectedDays}')::int
          AND jsonb_array_length(d.payload->'publications')=(d.payload#>>'{annual,expectedDays}')::int
          AND (d.payload#>>'{annual,count}')::bigint>=0
        ON CONFLICT DO NOTHING RETURNING artifact_id
      `,[...scope,artifactId,at])
      return rows.length===1
    },
    async read(artifactId:string) {
      const at=now()
      if(!idOkay(artifactId)||!validTime(at))return null
      const {rows}=await db.query<{
        payload:unknown;created_at_ms:number;decision:'approve'|'return'|null;reviewed_at_ms:number|null;finalized_at_ms:number|null;
      }>(postgresAgendaActor+`
        SELECT d.payload,d.created_at_ms::double precision,r.decision,r.reviewed_at_ms::double precision,f.finalized_at_ms::double precision
        FROM actor JOIN ayn_analytics_rehearsal.annual_drafts d ON d.workspace_id=$4 AND d.artifact_id=$5 AND d.created_at_ms<=$6
        LEFT JOIN ayn_analytics_rehearsal.annual_reviews r
          ON r.workspace_id=d.workspace_id AND r.artifact_id=d.artifact_id AND r.reviewed_at_ms<=$6
        LEFT JOIN ayn_analytics_rehearsal.annual_finals f
          ON f.workspace_id=r.workspace_id AND f.artifact_id=r.artifact_id AND f.finalized_at_ms<=$6
      `,[...scope,artifactId,at])
      const row=rows[0]
      if(!row)return null
      return {
        artifactId,createdAt:iso(row.created_at_ms),synthetic:true,
        state:row.finalized_at_ms!==null?'final':row.decision==='approve'?'approved':row.decision==='return'?'returned':'draft',
        reviewedAt:row.reviewed_at_ms===null?null:iso(row.reviewed_at_ms),
        finalizedAt:row.finalized_at_ms===null?null:iso(row.finalized_at_ms),
        report:annualExecutiveReportResponse.parse(row.payload),
      } as const
    },
  }
}
