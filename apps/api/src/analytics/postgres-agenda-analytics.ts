import type {AgendaAnalyticsQuery,AgendaAnalyticsResponse} from '@ayn/contracts'
import type {AccessIdentity} from '../access/identity'
import type {QueryClient} from '../access/postgres-delegation'
import {postgresAgendaActor} from '../agenda/postgres-agenda'

const cadenceWidth = {month:1,quarter:3,year:12} as const

/** Existing IAM and Agenda index; one scoped year and one current-data query, not a historical snapshot. */
export async function postgresAgendaAnalytics(
  db:QueryClient,identity:AccessIdentity,idHash:string,workspace:string,{year,cadence}:AgendaAnalyticsQuery,
):Promise<AgendaAnalyticsResponse|null> {
  const {rows} = await db.query<{monthly:{month:number;count:number}[]}>(postgresAgendaActor+`
    SELECT summary.monthly FROM actor
    CROSS JOIN LATERAL (
      SELECT COALESCE(jsonb_agg(to_jsonb(by_month) ORDER BY month),'[]'::jsonb) AS monthly
      FROM (
        SELECT EXTRACT(MONTH FROM to_timestamp(a.starts_at / 1000.0) AT TIME ZONE 'Asia/Jakarta')::int AS month,
          count(*)::int AS count
        FROM ayn_office.agenda_entries a
        WHERE a.workspace_id=$4 AND a.status='scheduled' AND a.visibility='office'
          AND a.starts_at >= (EXTRACT(EPOCH FROM make_timestamptz($5::int,1,1,0,0,0,'Asia/Jakarta')) * 1000)::bigint
          AND a.starts_at < (EXTRACT(EPOCH FROM make_timestamptz($5::int+1,1,1,0,0,0,'Asia/Jakarta')) * 1000)::bigint
        GROUP BY 1
      ) by_month
    ) summary`,[idHash,identity.subject,identity.email,workspace,year])
  const result=rows[0]
  if (!result) return null
  const months=new Map(result.monthly.map(row=>[row.month,row.count]))
  const step=cadenceWidth[cadence]
  const civil=(m:number)=>m>12 ? (year+1)+'-01-01' : year+'-'+String(m).padStart(2,'0')+'-01'
  return {
    metric:'active_office_agenda_starts',coverage:'all_matching_current_rows',timezone:'Asia/Jakarta',year,cadence,
    periods:Array.from({length:12/step},(_,index)=>{
      const start=index*step+1
      const key=cadence==='month'?civil(start).slice(0,7):cadence==='quarter'?year+'-Q'+(index+1):String(year)
      let count=0
      for(let m=start;m<start+step;m++)count+=months.get(m)??0
      return {key,from:civil(start),toExclusive:civil(start+step),count}
    }),
  }
}
