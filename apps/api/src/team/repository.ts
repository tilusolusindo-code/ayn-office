import type { TeamMembersPage, TeamTaskCreate, TeamTasksPage, TeamTasksQuery, TeamTaskTransition } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import type { AccessIdentity } from '../access/identity'
import { checklistRepository } from './checklist-repository'
import { commentRepository } from './comment-repository'
import { transferRepository } from './transfer-repository'
import { attachmentRepository } from './attachment-repository'
import type { AttachmentBucket } from '../env'
import { teamPermissions } from './scope'

const limit = 20
const utc = (seconds: number) => new Date(seconds * 1000).toISOString()


type MemberRow = Omit<TeamMembersPage['entries'][number], 'expiresAt'> & { expires_at: number }
type TaskEntry = TeamTasksPage['entries'][number]
type TaskRow = Omit<TaskEntry, 'dueAt' | 'allowedStatuses' | 'checklist' | 'canManageChecklist' | 'canCheckItems' | 'canTransfer'> & {
  due_at: number; created_at: number; allowed: string; checklist_json: string; can_manage: number; can_check: number; can_transfer: number
}

export function teamRepository(db: D1Database, identity: AccessIdentity, sessionHash: string, mandate: string, bucket?: AttachmentBucket) {
  const actor = [sessionHash, identity.subject, identity.email, mandate] as const
  const query = (sql: string) => db.prepare(teamPermissions + sql)

  return {
    ...checklistRepository(db, actor),
    ...commentRepository(db, actor),
    ...transferRepository(db, actor),
    ...attachmentRepository(db, actor, bucket),
    async members(after?: string): Promise<TeamMembersPage | null> {
      const [permission, page] = await db.batch([
        query('SELECT id FROM actor').bind(...actor),
        query(`
          SELECT m.id AS mandateId, i.email, m.role, m.expires_at,
            e.name AS eventName, d.name AS divisionName
          FROM permitted AS p JOIN active_mandates AS m ON m.id = p.id
          JOIN identities AS i ON i.subject = m.subject
          LEFT JOIN access_events AS e ON e.workspace_id = m.workspace_id AND e.id = m.event_id
          LEFT JOIN access_divisions AS d ON d.workspace_id = m.workspace_id AND d.event_id = m.event_id AND d.id = m.division_id
          WHERE p.can_review = 1 AND (?5 IS NULL OR m.id > ?5)
          ORDER BY m.id LIMIT ?6
        `).bind(...actor, after ?? null, limit + 1),
      ])
      if (!permission?.results.length || !page) return null
      const rows = page.results as unknown as MemberRow[]
      const entries = rows.slice(0, limit).map(({ expires_at, ...member }) => ({ ...member, expiresAt: utc(expires_at) }))
      return { entries, next: rows.length > limit ? entries.at(-1)!.mandateId : null }
    },

    async tasks(cursor: TeamTasksQuery): Promise<TeamTasksPage | null> {
      const [permission, page] = await db.batch([
        query('SELECT id FROM actor').bind(...actor),
        query(`
          SELECT t.id, t.assignee_mandate_id AS assigneeMandateId, i.email AS assigneeEmail,
            t.title, t.description, t.due_at, t.status, t.version, t.created_at, t.assignment_generation AS assignmentGeneration,
            (SELECT json_group_array(r.next_status) FROM team_task_transitions AS r
              WHERE r.can_review = p.can_review AND r.previous_status = t.status AND active.id IS NOT NULL
                AND (r.next_status <> 'submitted' OR NOT EXISTS (
                  SELECT 1 FROM team_task_checklist WHERE task_id = t.id AND state = 'open'
                ))) AS allowed,
            (SELECT json_group_array(json_object('id', item.id, 'label', item.label,
                'completed', json(CASE WHEN item.state = 'done' THEN 'true' ELSE 'false' END)))
              FROM (SELECT id, label, state FROM team_task_checklist
                WHERE task_id = t.id AND state <> 'removed' ORDER BY created_version, id) AS item
            ) AS checklist_json,
            (p.can_review = 1 AND active.id IS NOT NULL AND t.status IN ('assigned', 'in_progress')) AS can_manage,
            (p.can_review = 0 AND active.id IS NOT NULL AND t.status = 'in_progress') AS can_check,
            (p.can_review = 1 AND t.status <> 'completed') AS can_transfer
          FROM permitted AS p JOIN team_tasks AS t ON t.assignee_mandate_id = p.id
          JOIN mandates AS m ON m.id = p.id JOIN identities AS i ON i.subject = m.subject
          LEFT JOIN active_mandates AS active ON active.id = p.id
          WHERE (?5 IS NULL OR (t.created_at, t.id) < (?5, ?6))
          ORDER BY t.created_at DESC, t.id DESC LIMIT ?7
        `).bind(...actor, cursor.beforeAt ? Date.parse(cursor.beforeAt) / 1000 : null, cursor.beforeId ?? null, limit + 1),
      ])
      if (!permission?.results.length || !page) return null
      const rows = page.results as unknown as TaskRow[]
      const entries = rows.slice(0, limit).map((row) => ({
        id: row.id, title: row.title, description: row.description, dueAt: utc(row.due_at),
        assigneeMandateId: row.assigneeMandateId, assigneeEmail: row.assigneeEmail,
        status: row.status, version: row.version, allowedStatuses: JSON.parse(row.allowed) as TaskEntry['allowedStatuses'],
        checklist: JSON.parse(row.checklist_json) as TaskEntry['checklist'],
        canManageChecklist: Boolean(row.can_manage), canCheckItems: Boolean(row.can_check),
        assignmentGeneration: row.assignmentGeneration, canTransfer: Boolean(row.can_transfer),
      }))
      const last = rows.length > limit ? rows[limit - 1] : undefined
      return { entries, next: last ? { at: utc(last.created_at), id: last.id } : null }
    },

    async create(input: TeamTaskCreate) {
      const due = Math.floor(Date.parse(input.dueAt) / 1000)
      const bindings = [...actor, input.id, input.assigneeMandateId, input.title, input.description, due] as const
      const authorizedAssignee = `
        SELECT p.id FROM permitted AS p JOIN active_mandates AS m ON m.id = p.id
        WHERE p.can_review = 1 AND p.id = ?6
      `
      const inserted = await query(`
        INSERT INTO team_tasks (id, assignee_mandate_id, created_by_mandate_id, updated_by_mandate_id,
          title, description, due_at, created_at)
        SELECT ?5, m.id, ?4, ?4, ?7, ?8, ?9, unixepoch()
        FROM active_mandates AS m WHERE m.id = (${authorizedAssignee}) AND ?9 > unixepoch() AND ?9 <= m.expires_at
        ON CONFLICT(id) DO NOTHING RETURNING id
      `).bind(...bindings).first()
      if (inserted) return 'created'
      const replay = await query(`
        SELECT 1 FROM team_tasks AS t
        WHERE t.id = ?5 AND t.assignee_mandate_id = (${authorizedAssignee}) AND t.created_by_mandate_id = ?4
          AND t.title = ?7 AND t.description = ?8 AND t.due_at = ?9
      `).bind(...bindings).first()
      if (replay) return 'replayed'
      return await query(authorizedAssignee).bind(...actor, null, input.assigneeMandateId).first() ? 'conflict' : 'not_found'
    },

    async transition(id: string, input: TeamTaskTransition) {
      const updated = await query(`
        UPDATE team_tasks SET status = ?7, version = version + 1, updated_by_mandate_id = ?4
        WHERE id = ?5 AND version = ?6
          AND (?7 <> 'submitted' OR NOT EXISTS (
            SELECT 1 FROM team_task_checklist WHERE task_id = team_tasks.id AND state = 'open'
          )) AND EXISTS (
          SELECT 1 FROM permitted AS p JOIN active_mandates AS m ON m.id = p.id
          JOIN team_task_transitions AS r ON r.can_review = p.can_review
          WHERE p.id = team_tasks.assignee_mandate_id AND r.previous_status = team_tasks.status AND r.next_status = ?7
        )
        RETURNING id
      `).bind(...actor, id, input.version, input.status).first()
      if (updated) return 'updated'
      const visible = await query(`
        SELECT 1 FROM permitted AS p JOIN team_tasks AS t ON t.assignee_mandate_id = p.id WHERE t.id = ?5
      `).bind(...actor, id).first()
      return visible ? 'conflict' : 'not_found'
    },
  }
}
