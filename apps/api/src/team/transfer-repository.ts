import type { TeamTransferInput, TeamTransferOptions } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import { teamPermissions } from './scope'

const limit = 20
const utc = (seconds: number) => new Date(seconds * 1000).toISOString()
const transferScope = `
  , transfer_task AS (
    SELECT t.*, old.subject AS old_subject, old.workspace_id, old.event_id, old.division_id, old.role
    FROM permitted AS p JOIN team_tasks AS t ON t.assignee_mandate_id = p.id
    JOIN mandates AS old ON old.id = p.id
    WHERE t.id = ?5 AND p.can_review = 1
  ), candidates AS (
    SELECT m.* FROM transfer_task AS t JOIN permitted AS p ON p.can_review = 1
    JOIN active_mandates AS m ON m.id = p.id
    WHERE t.status <> 'completed' AND m.id <> t.assignee_mandate_id AND m.subject <> t.old_subject
      AND m.workspace_id = t.workspace_id AND m.event_id IS t.event_id AND m.division_id IS t.division_id
      AND m.role = t.role
  )
`
type Candidate = Omit<TeamTransferOptions['entries'][number], 'expiresAt'> & { expires_at: number }

export function transferRepository(db: D1Database, actor: readonly [string, string, string, string]) {
  const query = (sql: string) => db.prepare(teamPermissions + transferScope + sql)

  return {
    async transferOptions(taskId: string, after?: string): Promise<TeamTransferOptions | null> {
      const [permission, page] = await db.batch([
        query("SELECT version FROM transfer_task WHERE status <> 'completed'").bind(...actor, taskId),
        query(`
          SELECT m.id AS mandateId, i.email, m.role, m.expires_at,
            e.name AS eventName, d.name AS divisionName
          FROM candidates AS m JOIN identities AS i ON i.subject = m.subject
          LEFT JOIN access_events AS e ON e.workspace_id = m.workspace_id AND e.id = m.event_id
          LEFT JOIN access_divisions AS d ON d.workspace_id = m.workspace_id AND d.event_id = m.event_id AND d.id = m.division_id
          WHERE (?6 IS NULL OR m.id > ?6) ORDER BY m.id LIMIT ?7
        `).bind(...actor, taskId, after ?? null, limit + 1),
      ])
      if (!permission?.results.length || !page) return null
      const rows = page.results as unknown as Candidate[]
      const entries = rows.slice(0, limit).map(({ expires_at, ...member }) => ({ ...member, expiresAt: utc(expires_at) }))
      return { version: (permission.results[0] as { version: number }).version,
        entries, next: rows.length > limit ? entries.at(-1)!.mandateId : null }
    },

    async transfer(taskId: string, input: TeamTransferInput) {
      const due = Math.floor(Date.parse(input.dueAt) / 1000)
      const inserted = await query(`
        INSERT INTO team_task_transfers(task_id, version, assignment_generation, actor_mandate_id,
          previous_assignee_id, new_assignee_id, previous_status, previous_due_at, new_due_at, reason, occurred_at)
        SELECT t.id, t.version + 1, t.assignment_generation + 1, ?4, t.assignee_mandate_id, m.id, t.status,
          t.due_at, ?8, ?9, unixepoch()
        FROM transfer_task AS t JOIN candidates AS m ON m.id = ?6
        WHERE t.version = ?7 AND ?8 > unixepoch() AND ?8 <= m.expires_at
        ON CONFLICT(task_id, version) DO NOTHING RETURNING version
      `).bind(...actor, taskId, input.newAssigneeMandateId, input.version, due, input.reason).first()
      if (inserted) return 'updated'
      return await query('SELECT 1 FROM transfer_task').bind(...actor, taskId).first() ? 'conflict' : 'not_found'
    },
  }
}
