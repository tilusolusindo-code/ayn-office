import type {QueryClient} from '../access/postgres-delegation'
import {createWibSnapshotRehearsal,parseWibRehearsalJob,wibRehearsalSchedule} from './wib-snapshot-rehearsal'

import {validWibReceipt} from './wib-snapshot-integrity'

const iso=(milliseconds:number)=>new Date(milliseconds).toISOString()
export const activeOfficeAgendaMetric='active_office_agenda_starts' as const
type ManifestCounts={
  revision:number; completed_through_ms:number; expected:number; unique_expected:number; invalid_ids:number;
  missing:number; extra:number; outside:number; agenda_count:number;
}
type SnapshotExecutiveReport={
  metric:typeof activeOfficeAgendaMetric; businessDate:string; metricVersion:string; timezone:'Asia/Jakarta';
  dataWindow:{from:string;toExclusive:string}; sourceRevision:string; count:number; publishedAt:string;
}

/** Verifies the exact manifest identity set as of run time, not just its declared count. */
export async function readVerifiedFixtureAgenda(db:QueryClient,input:unknown) {
  const run=parseWibRehearsalJob(input)
  const at=Date.parse(run.runAt)
  const clock=wibRehearsalSchedule(run.businessDate)
  const {rows}=await db.query<ManifestCounts>(`
    WITH manifest AS (
      SELECT revision, completed_through_ms, expected_ids
      FROM ayn_analytics_rehearsal.source_manifests
      WHERE workspace_id=$1 AND business_date=$2::date AND announced_at_ms<=$3
      ORDER BY revision DESC LIMIT 1
    ), expected AS (
      SELECT value #>> '{}' AS id, jsonb_typeof(value) AS kind
      FROM manifest CROSS JOIN LATERAL jsonb_array_elements(manifest.expected_ids)
    ), arrived AS (
      SELECT r.agenda_id,r.starts_at_ms,r.visibility,r.status
      FROM manifest m JOIN ayn_analytics_rehearsal.source_agenda_rows r ON r.revision=m.revision
      WHERE r.workspace_id=$1 AND r.business_date=$2::date AND r.received_at_ms<=$3
    )
    SELECT revision, completed_through_ms::double precision,
      (SELECT count(*)::int FROM expected) AS expected,
      (SELECT count(DISTINCT id)::int FROM expected) AS unique_expected,
      (SELECT count(*)::int FROM expected WHERE kind<>'string' OR id IS NULL OR id !~ '^fixture-[a-z0-9-]{1,60}$') AS invalid_ids,
      (SELECT count(*)::int FROM expected e WHERE NOT EXISTS(SELECT 1 FROM arrived a WHERE a.agenda_id=e.id)) AS missing,
      (SELECT count(*)::int FROM arrived a WHERE NOT EXISTS(SELECT 1 FROM expected e WHERE e.id=a.agenda_id)) AS extra,
      (SELECT count(*)::int FROM arrived WHERE starts_at_ms<$4 OR starts_at_ms>=$5) AS outside,
      (SELECT count(*)::int FROM arrived WHERE visibility='office' AND status='scheduled') AS agenda_count
    FROM manifest
  `,[run.workspaceId,run.businessDate,at,clock.fromMs,clock.toMs])
  const row=rows[0]
  if(!row)return {status:'waiting_for_manifest'} as const
  if(row.invalid_ids||row.expected!==row.unique_expected||row.extra||row.outside)
    return {status:'invalid_manifest',missing:row.missing,extra:row.extra,outsideWindow:row.outside} as const
  if(row.missing||row.completed_through_ms<clock.toMs)
    return {status:'waiting_for_source',missing:row.missing,coverageThrough:iso(row.completed_through_ms)} as const
  return {status:'verified',source:{
    metric:activeOfficeAgendaMetric,workspaceId:run.workspaceId,count:row.agenda_count,
    windowFrom:iso(clock.fromMs),windowToExclusive:iso(clock.toMs),completedThrough:iso(row.completed_through_ms),
    sourceRevision:'fixture-rev-'+row.revision,
  }} as const
}

async function readPublishedReport(db:QueryClient,run:ReturnType<typeof parseWibRehearsalJob>):Promise<SnapshotExecutiveReport|null> {
  // Always read the exact published snapshot, never reaggregate today's source.
  const {rows}=await db.query<{window_from_ms:number;window_to_ms:number;published_at_ms:number;source_revision:string;agenda_count:number}>(`
    SELECT s.window_from_ms::double precision,s.window_to_ms::double precision,
      p.published_at_ms::double precision,s.source_revision,s.agenda_count
    FROM ayn_analytics_rehearsal.reports p JOIN ayn_analytics_rehearsal.snapshots s
      USING (workspace_id,business_date,metric_version)
    WHERE p.workspace_id=$1 AND p.business_date=$2::date AND p.metric_version=$3 AND p.published_at_ms<=$4 AND ${validWibReceipt('s','p')}
  `,[run.workspaceId,run.businessDate,run.metricVersion,Date.parse(run.runAt)])
  const row=rows[0]
  if(!row)return null
  const report:SnapshotExecutiveReport={
    metric:activeOfficeAgendaMetric,businessDate:run.businessDate,metricVersion:run.metricVersion,timezone:'Asia/Jakarta',
    dataWindow:{from:iso(row.window_from_ms),toExclusive:iso(row.window_to_ms)},
    count:row.agenda_count,sourceRevision:row.source_revision,publishedAt:iso(row.published_at_ms),
  }
  return report
}

export function syntheticAgendaPipeline(db:QueryClient) {
  const rehearsal=createWibSnapshotRehearsal(db)
  return {
    async capture(input:unknown) {
      const run=parseWibRehearsalJob(input)
      if(Date.parse(run.runAt)<wibRehearsalSchedule(run.businessDate).analyticsAtMs)return {status:'not_due'} as const
      const verification=await readVerifiedFixtureAgenda(db,input)
      if(verification.status!=='verified')return verification
      return rehearsal.capture(input,verification.source)
    },
    async executiveReport(input:unknown) {
      const run=parseWibRehearsalJob(input)
      const result=await rehearsal.publish(input)
      if(result.status!=='published'&&result.status!=='replayed')return result
      const report=await readPublishedReport(db,run)
      if(!report)throw new Error('Published snapshot unavailable')
      return {status:result.status,report}
    },
  }
}

/** Read-only correction review. Never publishes, applies or supersedes a report. */
export async function previewFixtureExecutiveCorrection(db:QueryClient,input:unknown) {
  const run=parseWibRehearsalJob(input)
  const original=await readPublishedReport(db,run)
  if(!original)return {status:'no_published_report',businessDate:run.businessDate} as const
  const latest=await readVerifiedFixtureAgenda(db,input)
  if(latest.status!=='verified')return {status:'source_not_ready',reason:latest.status,original} as const

  const candidate={count:latest.source.count,sourceRevision:latest.source.sourceRevision,
    coverageThrough:latest.source.completedThrough,observedAsOf:run.runAt}
  const countDelta=candidate.count-original.count
  const status=countDelta!==0?'count_changed':candidate.sourceRevision!==original.sourceRevision?'provenance_changed':'unchanged'
  return {status,original,candidate,countDelta} as const
}
