import type {AccessIdentity} from '../access/identity'
import type {QueryClient} from '../access/postgres-delegation'
import {postgresAgendaActor} from '../agenda/postgres-agenda'
import {activeOfficeAgendaMetric} from './synthetic-agenda-pipeline'
import {parseWibRehearsalJob,wibRehearsalSchedule} from './wib-snapshot-rehearsal'

type PublicationRow={
  published_at_ms:number; captured_at_ms:number; window_from_ms:number; window_to_ms:number;
  watermark_ms:number; source_revision:string; agenda_count:number;
}

const iso=(ms:number)=>new Date(ms).toISOString()
const limitations=Object.freeze([
  'synthetic_rehearsal_only',
  'one_closed_wib_day_not_annual',
  'office_agenda_scheduled_starts_only',
  'source_identity_reconciliation_not_attested_by_snapshot',
  'no_attachments_external_export_or_download_audit',
] as const)

/** Detached manifest for the exact immutable fixture publication. This is not a live or annual report.
 * Caller provides the verified identity, session hash and trusted as-of clock. */
export async function readFixtureReportManifest(
  db:QueryClient,identity:AccessIdentity,idHash:string,request:unknown,
) {
  const {workspaceId,businessDate,metricVersion,runAt}=parseWibRehearsalJob(request)
  const at=Date.parse(runAt)
  const schedule=wibRehearsalSchedule(businessDate)
  if(at<schedule.reportAtMs)return null

  const {rows}=await db.query<PublicationRow>(postgresAgendaActor+`
    SELECT p.published_at_ms::double precision,s.captured_at_ms::double precision,
      s.window_from_ms::double precision,s.window_to_ms::double precision,s.watermark_ms::double precision,
      s.source_revision,s.agenda_count
    FROM actor
    JOIN ayn_analytics_rehearsal.reports p ON p.workspace_id=$4
      AND p.business_date=$5::date AND p.metric_version=$6 AND p.published_at_ms<=$7
    JOIN ayn_analytics_rehearsal.snapshots s USING (workspace_id,business_date,metric_version)
  `,[idHash,identity.subject,identity.email,workspaceId,businessDate,metricVersion,at])
  const row=rows[0]
  if(!row)return null
  if(![
    row.published_at_ms,row.captured_at_ms,row.window_from_ms,row.window_to_ms,row.watermark_ms,row.agenda_count,
  ].every(Number.isSafeInteger)||row.agenda_count<0||
    row.window_from_ms!==schedule.fromMs||row.window_to_ms!==schedule.toMs||
    row.watermark_ms<row.window_to_ms||row.watermark_ms>row.captured_at_ms||
    row.captured_at_ms<schedule.analyticsAtMs||row.published_at_ms<schedule.reportAtMs||
    row.published_at_ms<row.captured_at_ms||row.published_at_ms>at||
    !/^fixture-[a-z0-9-]{1,60}$/.test(row.source_revision))
    throw new Error('Inconsistent fixture publication')

  return Object.freeze({
    manifestVersion:1, synthetic:true, artifact:Object.freeze({
      kind:'published_agenda_snapshot',
      // Key of the persisted publication and its exact snapshot; this is not an export filename or blob URL.
      id:`fixture-executive-agenda:${workspaceId}:${businessDate}:${metricVersion}`,
      workspaceId,businessDate,metricVersion,
      publishedAt:iso(row.published_at_ms),capturedAt:iso(row.captured_at_ms),
    }),
    period:Object.freeze({
      granularity:'day',timezone:'Asia/Jakarta',from:iso(row.window_from_ms),toExclusive:iso(row.window_to_ms),
    }),
    source:Object.freeze({kind:'synthetic_office_agenda',revision:row.source_revision}),
    metric:Object.freeze({id:activeOfficeAgendaMetric,version:metricVersion,count:row.agenda_count}),
    // The persisted watermark describes a single fixture feed; it is not proof of completeness outside it.
    coverage:Object.freeze({
      status:'fixture_window_closed',evidence:'persisted_fixture_watermark',completedThrough:iso(row.watermark_ms),
    }),
    limitations,
  } as const)
}
