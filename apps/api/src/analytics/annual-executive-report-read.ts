import type {AnnualExecutiveReportQuery,AnnualExecutiveReportResponse} from '../../../../packages/contracts/src/annual-executive-report'
import type {AccessIdentity} from '../access/identity'
import type {QueryClient} from '../access/postgres-delegation'
import {postgresAgendaActor} from '../agenda/postgres-agenda'
import {wibRehearsalSchedule} from './wib-snapshot-rehearsal'

type Publication={
  business_date:string;published_at_ms:number;captured_at_ms:number;window_from_ms:number;
  window_to_ms:number;watermark_ms:number;source_revision:string;agenda_count:number;
}
type Row={publications:Publication[]}
const dayMs=86_400_000
const date=(year:number,month:number)=>new Date(Date.UTC(year,month,1)).toISOString().slice(0,10)
const iso=(ms:number)=>new Date(ms).toISOString()

/** Synthetic preview scoped to owner/PA with a server-selected as-of cutoff.
 * A publication with business date D closes the prior WIB day, not D itself. */
export async function readAnnualExecutiveReportFixture(
  db:QueryClient,identity:AccessIdentity,idHash:string,workspace:string,query:AnnualExecutiveReportQuery,checkedAt:number,
):Promise<AnnualExecutiveReportResponse|null> {
  if(!/^fixture-[a-z0-9-]{1,60}$/.test(workspace))return null
  const start=date(query.year,0),end=date(query.year+1,0)
  const {rows}=await db.query<Row>(postgresAgendaActor+`
    SELECT COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'business_date',to_char(s.business_date,'YYYY-MM-DD'),
        'window_from_ms',s.window_from_ms,'window_to_ms',s.window_to_ms,
        'captured_at_ms',s.captured_at_ms,'published_at_ms',p.published_at_ms,
        'watermark_ms',s.watermark_ms,'source_revision',s.source_revision,'agenda_count',s.agenda_count
      ) ORDER BY s.business_date)
      FROM ayn_analytics_rehearsal.reports p
      JOIN ayn_analytics_rehearsal.snapshots s USING (workspace_id,business_date,metric_version)
      WHERE p.workspace_id=$4 AND p.business_date>$5::date AND p.business_date<=$6::date
        AND p.metric_version=$7 AND p.published_at_ms<=$8
    ),'[]'::jsonb) AS publications
    FROM actor
  `,[idHash,identity.subject,identity.email,workspace,start,end,query.metricVersion,checkedAt])
  if(!rows[0])return null
  const row=rows[0]
  const buckets=Array.from({length:12},()=>({publishedDays:0,sum:0}))
  const publications=row.publications.map(p=>{
    const schedule=wibRehearsalSchedule(p.business_date)
    if(![p.window_from_ms,p.window_to_ms,p.captured_at_ms,p.published_at_ms,p.watermark_ms,p.agenda_count].every(Number.isSafeInteger)||
      p.window_from_ms!==schedule.fromMs||p.window_to_ms!==schedule.toMs||
      p.captured_at_ms<schedule.analyticsAtMs||p.published_at_ms<schedule.reportAtMs||
      p.published_at_ms<p.captured_at_ms||p.published_at_ms>checkedAt||
      p.watermark_ms<p.window_to_ms||p.watermark_ms>p.captured_at_ms||p.agenda_count<0)
      throw new Error('Inconsistent annual fixture publication')
    const dayWib=new Date(schedule.fromMs+25_200_000)
    const bucket=buckets[dayWib.getUTCMonth()]
    if(!bucket||dayWib.getUTCFullYear()!==query.year)throw new Error('Annual publication outside the WIB year')
    bucket.publishedDays++
    bucket.sum+=p.agenda_count
    return {
      businessDate:p.business_date,revision:p.source_revision,capturedAt:iso(p.captured_at_ms),
      publishedAt:iso(p.published_at_ms),completedThrough:iso(p.watermark_ms),count:p.agenda_count,
    }
  })
  const months=buckets.map((b,i)=>{
    const from=date(query.year,i),toExclusive=date(query.year,i+1)
    const expectedDays=(Date.parse(toExclusive)-Date.parse(from))/dayMs
    return {from,toExclusive,expectedDays,publishedDays:b.publishedDays,count:b.publishedDays===expectedDays?b.sum:null}
  })
  const quarters=Array.from({length:4},(_,i)=>{
    const part=months.slice(i*3,i*3+3)
    const expectedDays=part.reduce((n,m)=>n+m.expectedDays,0)
    const publishedDays=part.reduce((n,m)=>n+m.publishedDays,0)
    const count=part.reduce<number|null>((n,m)=>n===null||m.count===null?null:n+m.count,0)
    return {from:date(query.year,i*3),toExclusive:date(query.year,i*3+3),expectedDays,publishedDays,count}
  })
  const expectedDays=(Date.parse(end)-Date.parse(start))/dayMs
  const publishedDays=publications.length
  const complete=publishedDays===expectedDays
  return {
    synthetic:true,reportKind:'annual_agenda_preview',timezone:'Asia/Jakarta',
    year:query.year,metricVersion:query.metricVersion,asOf:iso(checkedAt),metric:'active_office_agenda_starts',
    state:complete?'ready_for_review':publishedDays===0?'no_publications':'incomplete',
    annual:{from:start,toExclusive:end,expectedDays,publishedDays,count:complete?buckets.reduce((n,b)=>n+b.sum,0):null},
    quarters,months,publications,
    limitations:['synthetic_office_agenda_only','closed_daily_publications_only','not_a_reviewed_or_final_report'],
  }
}
