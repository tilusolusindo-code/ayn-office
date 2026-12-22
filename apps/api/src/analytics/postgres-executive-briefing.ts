import type { AccessIdentity } from '../access/identity'
import type { QueryClient, TransactionClient } from '../access/postgres-delegation'
import { scopePostgres } from '../postgres/request-scope'
import { postgresTeamPermissions } from '../team/scope'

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

/** Current-row aggregate; one statement under the exact session and office mandate, not a historic KPI. */
export async function postgresExecutiveBriefing(
  database: QueryClient & TransactionClient,
  actor: { identity: AccessIdentity; idHash: string; sessionToken: string | undefined },
  workspace: string, mandate: string, instant: number,
) {
  if (!actor.sessionToken) return null
  const db = scopePostgres(database, actor.identity.subject, actor.sessionToken, mandate)
  const row = (await db.query<Counts>(sql, [
    actor.idHash, actor.identity.subject, actor.identity.email, mandate, workspace, instant,
  ])).rows[0]
  if (!row) return null
  return {
    timezone: 'Asia/Jakarta', asOf: new Date(instant).toISOString(), businessDate: row.business_date,
    agenda: { coverage: 'all_current_office_overlaps', scheduled: row.scheduled, ongoing: row.ongoing },
    tasks: { coverage: 'all_visible_assignment_rows', open: row.open, overdue: row.overdue, submitted: row.submitted },
    approvals: { coverage: 'all_current_actionable_reviews', pendingReview: row.pending_review },
  } as const
}
