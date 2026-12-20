import {Hono} from 'hono'
import {executiveBriefingQuery,executiveBriefingResponse} from '../../../../packages/contracts/src/executive-briefing'
import {accessIdentityAuth,sessionId} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'
import {scopePostgres} from '../postgres/request-scope'
import {postgresTeamPermissions} from '../team/scope'

const sql=postgresTeamPermissions+`
  , clock AS (
    SELECT to_timestamp($6::double precision / 1000) AT TIME ZONE 'Asia/Jakarta' AS local_at
  ), wib AS (
    SELECT to_char(local_at,'YYYY-MM-DD') AS business_date,
      (extract(epoch FROM (date_trunc('day',local_at) AT TIME ZONE 'Asia/Jakarta'))*1000)::bigint AS start_ms,
      (extract(epoch FROM ((date_trunc('day',local_at)+interval '1 day') AT TIME ZONE 'Asia/Jakarta'))*1000)::bigint AS end_ms
    FROM clock
  )
  SELECT d.business_date,ag.scheduled,ag.ongoing,task.open,task.overdue,task.submitted,ap.pending_review
  FROM actor a CROSS JOIN wib d
  CROSS JOIN LATERAL (
    SELECT count(*)::int AS scheduled,count(*) FILTER(WHERE e.starts_at<=$6 AND e.ends_at>$6)::int AS ongoing
    FROM ayn_office.agenda_entries e
    WHERE e.workspace_id=a.workspace_id AND e.visibility='office' AND e.status='scheduled'
      AND e.starts_at<d.end_ms AND e.ends_at>d.start_ms
  ) ag
  CROSS JOIN LATERAL (
    SELECT count(*) FILTER(WHERE t.status<>'completed')::int AS open,
      count(*) FILTER(WHERE t.status<>'completed' AND t.due_at::double precision<$6::double precision/1000)::int AS overdue,
      count(*) FILTER(WHERE t.status='submitted')::int AS submitted
    FROM ayn_office.team_tasks t JOIN permitted p ON p.id=t.assignee_mandate_id
  ) task
  CROSS JOIN LATERAL (
    SELECT count(*)::int AS pending_review FROM ayn_office.approval_requests r
    JOIN ayn_office.active_approval_routes v
      ON v.requester_id=r.requester_mandate_id AND v.reviewer_id=r.reviewer_mandate_id
    WHERE r.reviewer_mandate_id=a.id AND r.status='pending'
  ) ap
  WHERE a.workspace_id=$5 AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL`

type Counts={business_date:string;scheduled:number;ongoing:number;open:number;overdue:number;submitted:number;pending_review:number}

/** One current, mandate-scoped statement against the actual PostgreSQL policies; not a historical snapshot or KPI. */
export function executiveBriefingFixtureRoutes(
  verify:AccessVerifier,database:(env:WorkerBindings)=>QueryClient & TransactionClient,now=Date.now,
) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,{'Cache-Control':'no-store'}))
  app.get('/api/v1/workspaces/:workspaceId/analytics/briefing',async c=>{
    c.header('Cache-Control','no-store')
    const workspace=c.req.param('workspaceId')
    if(c.env.APP_MODE!=='development'||!/^fixture-[a-z0-9-]{1,60}$/.test(workspace))
      return c.json({error:{code:'not_found'}},404)
    const actor=await session(c)
    if(!actor)return c.json({error:{code:'unauthorized'}},401)
    const query=executiveBriefingQuery.safeParse(c.req.query())
    if(!query.success||new URL(c.req.url).searchParams.size!==1)
      return c.json({error:{code:'invalid_request'}},400)
    const instant=now()
    const mandate=query.data.mandateId
    const db=scopePostgres(database(c.env),actor.identity.subject,sessionId(c),mandate)
    const result=(await db.query<Counts>(sql,[actor.idHash,actor.identity.subject,actor.identity.email,mandate,workspace,instant])).rows[0]
    if(!result)return c.json({error:{code:'not_found'}},404)
    return c.json(executiveBriefingResponse.parse({
      synthetic:true,timezone:'Asia/Jakarta',asOf:new Date(instant).toISOString(),businessDate:result.business_date,
      agenda:{coverage:'all_current_office_overlaps',scheduled:result.scheduled,ongoing:result.ongoing},
      tasks:{coverage:'all_visible_assignment_rows',open:result.open,overdue:result.overdue,submitted:result.submitted},
      approvals:{coverage:'all_current_actionable_reviews',pendingReview:result.pending_review},
    }))
  })
  return app
}
