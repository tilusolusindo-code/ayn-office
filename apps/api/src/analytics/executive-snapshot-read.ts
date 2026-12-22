import type {ExecutiveSnapshotQuery,ExecutiveSnapshotResponse,ExecutiveSnapshotStatus} from '@ayn/contracts'
import type {AccessIdentity} from '../access/identity'
import type {QueryClient} from '../access/postgres-delegation'
import {postgresAgendaActor} from '../agenda/postgres-agenda'
import {validWibReceipt,validWibSnapshot} from './wib-snapshot-integrity'
import {wibRehearsalSchedule} from './wib-snapshot-rehearsal'

const iso=(value:number)=>new Date(value).toISOString()
type View={status:ExecutiveSnapshotStatus;snapshot:ExecutiveSnapshotResponse|null}
type Row={captured_at_ms:number|null;published_at_ms:number|null;window_from_ms:number|null;
  window_to_ms:number|null;source_revision:string|null;agenda_count:number|null;previous_report_date:string|null;valid_snapshot:boolean;valid_receipt:boolean}

/** A protected reader over the disposable rehearsal tables, not a scheduler or a publisher. */
export async function readExecutiveSnapshotFixture(
  db:QueryClient,identity:AccessIdentity,idHash:string,workspace:string,query:ExecutiveSnapshotQuery,checkedAt:number,
):Promise<View|null> {
  if(!/^fixture-[a-z0-9-]{1,60}$/.test(workspace))return null
  const {rows}=await db.query<Row>(postgresAgendaActor+`
    SELECT s.captured_at_ms::double precision,p.published_at_ms::double precision,
      s.window_from_ms::double precision,s.window_to_ms::double precision,s.source_revision,s.agenda_count,
      ${validWibSnapshot('s')} AS valid_snapshot,${validWibReceipt('s','p')} AS valid_receipt,
      (
        SELECT to_char(earlier.business_date,'YYYY-MM-DD') FROM ayn_analytics_rehearsal.reports earlier
        JOIN ayn_analytics_rehearsal.snapshots prior USING (workspace_id,business_date,metric_version)
        WHERE ${validWibReceipt('prior','earlier')} AND earlier.workspace_id=$4 AND earlier.business_date<$5::date AND earlier.metric_version=$6 AND earlier.published_at_ms<=$7
        ORDER BY earlier.business_date DESC LIMIT 1
      ) AS previous_report_date
    FROM actor LEFT JOIN ayn_analytics_rehearsal.snapshots s
      ON s.workspace_id=$4 AND s.business_date=$5::date AND s.metric_version=$6 AND s.captured_at_ms<=$7
    LEFT JOIN ayn_analytics_rehearsal.reports p
      ON (p.workspace_id,p.business_date,p.metric_version)=(s.workspace_id,s.business_date,s.metric_version) AND p.published_at_ms<=$7
  `,[idHash,identity.subject,identity.email,workspace,query.date,query.metricVersion,checkedAt])
  const row=rows[0]
  if(!row)return null
  const clocks=wibRehearsalSchedule(query.date)
  const base={
    businessDate:query.date,metricVersion:query.metricVersion,timezone:'Asia/Jakarta' as const,synthetic:true as const,
  }
  const statusFields={...base,checkedAt:iso(checkedAt),captureDueAt:iso(clocks.analyticsAtMs),
    publishDueAt:iso(clocks.reportAtMs),previousReportDate:row.previous_report_date}
  if(row.valid_receipt&&row.published_at_ms!==null&&row.window_from_ms!==null&&row.window_to_ms!==null&&
      row.source_revision!==null&&row.agenda_count!==null){
    const publishedAt=iso(row.published_at_ms)
    return {
      status:{...statusFields,state:'published',publishedAt},
      snapshot:{...base,metric:'active_office_agenda_starts',sourceRevision:row.source_revision,publishedAt,
        dataWindow:{from:iso(row.window_from_ms),toExclusive:iso(row.window_to_ms)},count:row.agenda_count},
    }
  }
  if(row.published_at_ms!==null||(row.captured_at_ms!==null&&!row.valid_snapshot))throw new Error('Inconsistent fixture snapshot or receipt')
  return {status:{...statusFields,
    state:checkedAt<clocks.analyticsAtMs?'not_due':row.captured_at_ms===null?'waiting_for_snapshot':'waiting_for_publication'},snapshot:null}
}
