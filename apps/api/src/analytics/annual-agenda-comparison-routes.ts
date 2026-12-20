import {Hono} from 'hono'
import {workspaceId} from '../../../../packages/contracts/src/agenda'
import {annualAgendaComparisonQuery,annualAgendaComparisonResponse,annualAgendaYearWindow} from '../../../../packages/contracts/src/annual-agenda-comparison'
import {accessIdentityAuth,sessionId} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'
import {scopePostgres} from '../postgres/request-scope'
import {annualAgendaSealJoins,annualAgendaSealPredicate} from './annual-agenda-seal'

type Db=QueryClient&TransactionClient
type IdentityRow={id:string;year:number;captured_at:Date|string;finalized_at:Date|string;month_counts:number[]}
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
const projection=(r:IdentityRow)=>({id:r.id,year:r.year,capturedAt:new Date(r.captured_at).toISOString(),
  finalizedAt:new Date(r.finalized_at).toISOString(),monthly:r.month_counts,
  total:r.month_counts.reduce((sum,value)=>sum+value,0)})

/** Compare only two exact finalized native archives, never live Agenda or draft data. */
export function annualAgendaComparisonRoutes(verify:AccessVerifier,database:(env:WorkerBindings)=>Db,
  enabled:(env:WorkerBindings)=>boolean=()=>false) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  const missing={error:{code:'not_found'}} as const
  app.onError((_err,c)=>c.json({error:{code:'unavailable'}},503,headers))
  app.get('/api/v1/workspaces/:workspaceId/analytics/annual-agenda-comparison',async c=>{
    if(c.env.APP_MODE!=='development'||!enabled(c.env))return c.json(missing,404,headers)
    const token=sessionId(c),access=token&&await session(c)
    if(!access||!token)return c.json({error:{code:'unauthorized'}},401,headers)
    const w=workspaceId.safeParse(c.req.param('workspaceId'))
    const params=new URL(c.req.url).searchParams
    const q=annualAgendaComparisonQuery.safeParse(Object.fromEntries(params))
    if(!w.success||!q.success||params.size!==(q.success&&q.data.includeBasis?4:3))return c.json({error:{code:'invalid_request'}},400,headers)
    const {mandateId,fromArtifactId,toArtifactId,includeBasis}=q.data
    const db=scopePostgres(database(c.env),access.identity.subject,token,mandateId)
    const {rows}=await db.query<IdentityRow>(`
      SELECT d.artifact_id AS id,d.year,d.month_counts,d.captured_at,f.finalized_at
      FROM ayn_office.annual_agenda_actor() a JOIN ayn_office.identities i ON i.subject=a.subject
      ${annualAgendaSealJoins}
      WHERE a.workspace_id=$1 AND i.email=$2 AND f.artifact_id IN ($3,$4) AND ${annualAgendaSealPredicate}
    `,[w.data,access.identity.email,fromArtifactId,toArtifactId])
    const left=rows.find(row=>row.id===fromArtifactId),right=rows.find(row=>row.id===toArtifactId)
    if(!left||!right||left.year===right.year)return c.json(missing,404,headers)
    const from=projection(left),to=projection(right)
    return c.json(annualAgendaComparisonResponse.parse({
      metric:'native_office_agenda_at_capture',timezone:'Asia/Jakarta',from,to,
      monthlyDelta:to.monthly.map((n,i)=>n-from.monthly[i]!),totalDelta:to.total-from.total,
      ...(includeBasis?{basis:{
        definitionVersion:'agenda-scheduled-wib-start-v1',
        population:'same_workspace_scheduled_office_agenda_at_capture',
        cadence:'year',calendar:'Asia/Jakarta',
        fromPeriod:annualAgendaYearWindow(from.year),toPeriod:annualAgendaYearWindow(to.year),
        sourceRecordVersions:'not_recorded',geographicBoundary:'not_applicable',
        lateDataPolicy:'final_not_recomputed',
      }}:{}),
      interpretation:'difference_in_archived_agenda_counts_not_performance_or_causal_impact',
    }),200,headers)
  })
  return app
}
