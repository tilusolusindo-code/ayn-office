import {annualAgendaEvidenceResponse} from '../../../../packages/contracts/src/annual-agenda-evidence'
import type {QueryClient} from '../access/postgres-delegation'
import {annualAgendaSealJoins,annualAgendaSealPredicate} from './annual-agenda-seal'

type EvidenceRow={year:number;observed_at:Date|string;captured_at:Date|string;finalized_at:Date|string;
  month_counts:number[];completed:number;verified_final:number;late:number}
const iso=(value:Date|string)=>new Date(value).toISOString()

/** Scope and sealed Agenda identity are validated in the same read as the independently dated LPJ coverage.
 * Read only fixed aggregates; no report text, event IDs, finance, other geographies or publication action. */
export async function annualAgendaEvidence(db:QueryClient,workspace:string,email:string,id:string) {
  const {rows:[row]}=await db.query<EvidenceRow>(`
    WITH basis AS MATERIALIZED (
      SELECT d.workspace_id,d.year,d.month_counts,d.captured_at,f.finalized_at,statement_timestamp() AS observed_at
      FROM ayn_office.annual_agenda_actor() a JOIN ayn_office.identities i ON i.subject=a.subject
      ${annualAgendaSealJoins}
      WHERE a.workspace_id=$1 AND i.email=$2 AND d.artifact_id=$3 AND ${annualAgendaSealPredicate}
        AND row_security_active('ayn_office.pora_events'::regclass)
        AND row_security_active('ayn_office.pora_event_reports'::regclass)
    )
    SELECT b.year,b.month_counts,b.captured_at,b.finalized_at,b.observed_at,c.*
    FROM basis b CROSS JOIN LATERAL (
      SELECT count(*)::int AS completed,
        count(*) FILTER(WHERE verified.ok)::int AS verified_final,
        count(*) FILTER(WHERE verified.ok AND instant.ms>floor(extract(epoch FROM b.captured_at)*1000))::int AS late
      FROM ayn_office.pora_events e
      LEFT JOIN ayn_office.pora_event_reports r ON r.workspace_id=e.workspace_id AND r.event_id=e.id
      CROSS JOIN LATERAL(SELECT COALESCE(r.finalized_at_ms,r.updated_at*1000) AS ms) instant
      CROSS JOIN LATERAL(SELECT r.status='final' AND instant.ms BETWEEN e.ends_at_ms
        AND floor(extract(epoch FROM b.observed_at)*1000) AS ok) verified
      WHERE e.workspace_id=b.workspace_id AND e.status='completed'
        AND e.starts_at_ms>=extract(epoch FROM make_timestamptz(b.year,1,1,0,0,0,'Asia/Jakarta'))*1000
        AND e.starts_at_ms<extract(epoch FROM make_timestamptz(b.year+1,1,1,0,0,0,'Asia/Jakarta'))*1000
    ) c
  `,[workspace,email,id])
  if(!row)return null
  return annualAgendaEvidenceResponse.parse({
    year:row.year,timezone:'Asia/Jakarta',observedAt:iso(row.observed_at),state:'independent_evidence_not_joint_publication',
    agenda:{id,total:row.month_counts.reduce((sum,n)=>sum+n,0),capturedAt:iso(row.captured_at),finalizedAt:iso(row.finalized_at),
      definition:'sealed_scheduled_office_starts_wib'},
    pora:{completed:row.completed,verifiedFinal:row.verified_final,notVerified:row.completed-row.verified_final,
      finalizedAfterAgendaCapture:row.late,definition:'current_completed_starts_wib_and_verified_lpj_at_observation'},
  })
}
