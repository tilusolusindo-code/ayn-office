import type {QueryClient} from '../access/postgres-delegation'
import {validWibReceipt,validWibSnapshot} from './wib-snapshot-integrity'

function fieldsOnly(value:unknown,names:readonly string[]):Record<string,unknown> {
  if (!value||typeof value!=='object'||Array.isArray(value)||
      Object.keys(value).length!==names.length||names.some(name=>!Object.hasOwn(value,name))) throw new Error('Invalid rehearsal input')
  return value as Record<string,unknown>
}
function fixtureKey(value:unknown) {
  if(typeof value!=='string'||!/^fixture-[a-z0-9-]{1,60}$/.test(value))throw new Error('Invalid fixture key')
  return value
}
function instant(value:unknown) {
  if(typeof value!=='string'||!Number.isFinite(Date.parse(value))||new Date(value).toISOString()!==value)throw new Error('Invalid UTC instant')
  return value
}
function businessDate(value:unknown) {
  if(typeof value!=='string'||!/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(value)||
      !Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)throw new Error('Invalid WIB business date')
  return value
}
export function parseWibRehearsalJob(value:unknown) {
  const input=fieldsOnly(value,['synthetic','workspaceId','businessDate','metricVersion','runAt'])
  if(input.synthetic!==true||typeof input.metricVersion!=='string'||!/^v[1-9][0-9]{0,5}$/.test(input.metricVersion))throw new Error('Invalid rehearsal job')
  return {workspaceId:fixtureKey(input.workspaceId),businessDate:businessDate(input.businessDate),metricVersion:input.metricVersion,runAt:instant(input.runAt)}
}
function parseSource(value:unknown) {
  const input=fieldsOnly(value,['metric','workspaceId','windowFrom','windowToExclusive','completedThrough','sourceRevision','count'])
  if(input.metric!=='active_office_agenda_starts'||typeof input.count!=='number'||!Number.isInteger(input.count)||input.count<0||input.count>2_147_483_647)
    throw new Error('Invalid rehearsal metric')
  return {workspaceId:fixtureKey(input.workspaceId),windowFrom:instant(input.windowFrom),windowToExclusive:instant(input.windowToExclusive),
    completedThrough:instant(input.completedThrough),sourceRevision:fixtureKey(input.sourceRevision),count:input.count}
}
type Job=ReturnType<typeof parseWibRehearsalJob>
type Snapshot={captured_at_ms:number;watermark_ms:number;source_revision:string;agenda_count:number}
type Report={published_at_ms:number}
const dayMs=86_400_000
const fields='captured_at_ms::double precision,watermark_ms::double precision,source_revision,agenda_count'
const match='workspace_id=$1 AND business_date=$2::date AND metric_version=$3'

/** This fixed WIB offset is restricted to contemporary business dates by the schema. */
export function wibRehearsalSchedule(date:string) {
  const midnight=Date.parse(businessDate(date)+'T00:00:00+07:00')
  return {fromMs:midnight-dayMs,toMs:midnight,analyticsAtMs:midnight+3_600_000*3,reportAtMs:midnight+3_600_000*6}
}

const key=({workspaceId,businessDate,metricVersion}:Job)=>[workspaceId,businessDate,metricVersion]
const firstSnapshot=async (db:QueryClient,run:Job)=>(await db.query<Snapshot>(
  'SELECT '+fields+' FROM ayn_analytics_rehearsal.snapshots WHERE '+match,key(run))).rows[0]

/** Test-only adapter; no HTTP route, source connector, or deployed scheduler uses this module. */
export function createWibSnapshotRehearsal(db:QueryClient) {
  return {
    async capture(input:unknown,sourceInput:unknown) {
      const run=parseWibRehearsalJob(input)
      const at=Date.parse(run.runAt)
      const schedule=wibRehearsalSchedule(run.businessDate)
      if(at<schedule.analyticsAtMs)return {status:'not_due'} as const
      if(sourceInput===null)return {status:'waiting_for_source'} as const
      const feed=parseSource(sourceInput)
      if(feed.workspaceId!==run.workspaceId||Date.parse(feed.windowFrom)!==schedule.fromMs||Date.parse(feed.windowToExclusive)!==schedule.toMs)
        throw new Error('Source scope or period mismatch')
      const watermark=Date.parse(feed.completedThrough)
      if(watermark>at)throw new Error('Future source coverage')
      if(watermark<schedule.toMs)return {status:'waiting_for_source'} as const
      const inserted=await db.query<Snapshot>(`
        INSERT INTO ayn_analytics_rehearsal.snapshots
          (workspace_id,business_date,metric_version,window_from_ms,window_to_ms,captured_at_ms,watermark_ms,source_revision,agenda_count)
        VALUES ($1,$2::date,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING ${fields}
      `,[...key(run),schedule.fromMs,schedule.toMs,at,watermark,feed.sourceRevision,feed.count])
      if(inserted.rows[0])return {status:'captured',businessDate:run.businessDate} as const
      const existing=await firstSnapshot(db,run)
      if(!existing)throw new Error('Snapshot unavailable after duplicate')
      if(existing.captured_at_ms>at||existing.source_revision!==feed.sourceRevision||existing.agenda_count!==feed.count)
        return {status:'source_conflict',businessDate:run.businessDate} as const
      return {status:'replayed',businessDate:run.businessDate} as const
    },

    async publish(input:unknown) {
      const run=parseWibRehearsalJob(input)
      const at=Date.parse(run.runAt)
      if(at<wibRehearsalSchedule(run.businessDate).reportAtMs)return {status:'not_due'} as const
      const inserted=await db.query<Report>(`
        INSERT INTO ayn_analytics_rehearsal.reports (workspace_id,business_date,metric_version,published_at_ms)
        SELECT workspace_id,business_date,metric_version,$4
        FROM ayn_analytics_rehearsal.snapshots s WHERE ${match} AND captured_at_ms<=$4 AND ${validWibSnapshot('s')}
        ON CONFLICT DO NOTHING RETURNING published_at_ms::double precision
      `,[...key(run),at])
      if(inserted.rows[0])return {status:'published',businessDate:run.businessDate} as const
      const existing=await db.query<Report>(
        `SELECT p.published_at_ms::double precision FROM ayn_analytics_rehearsal.reports p
        JOIN ayn_analytics_rehearsal.snapshots s USING (workspace_id,business_date,metric_version)
        WHERE ${match} AND p.published_at_ms<=$4 AND ${validWibReceipt('s','p')}`,
        [...key(run),at])
      if(existing.rows[0])return {status:'replayed',businessDate:run.businessDate} as const
      const last=await db.query<{business_date:string}>(`
        SELECT business_date::text FROM ayn_analytics_rehearsal.reports earlier
        JOIN ayn_analytics_rehearsal.snapshots prior USING (workspace_id,business_date,metric_version)
        WHERE workspace_id=$1 AND business_date<$2::date AND metric_version=$3 AND published_at_ms<=$4
          AND ${validWibReceipt('prior','earlier')}
        ORDER BY business_date DESC LIMIT 1
      `,[...key(run),at])
      return {status:'waiting_for_snapshot',businessDate:run.businessDate,previousReportDate:last.rows[0]?.business_date??null} as const
    },
  }
}
