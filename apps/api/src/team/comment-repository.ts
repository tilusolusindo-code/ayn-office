import type { TeamCommentCreate, TeamCommentsPage, TeamCommentsQuery } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import { teamPermissions } from './scope'

const limit = 20
const visibleTask = `
  , visible_task AS (
    SELECT t.id, t.assignment_generation, (active.id IS NOT NULL AND t.status <> 'completed') AS can_comment
    FROM permitted AS p JOIN team_tasks AS t ON t.assignee_mandate_id = p.id
    LEFT JOIN active_mandates AS active ON active.id = p.id
    WHERE t.id = ?5
  )
`
type CommentRow = Omit<TeamCommentsPage['entries'][number], 'createdAt'> & { created_at: number }

export function commentRepository(db: D1Database, actor: readonly [string, string, string, string]) {
  const query = (sql: string) => db.prepare(teamPermissions + visibleTask + sql)

  return {
    async comments(taskId: string, cursor: TeamCommentsQuery): Promise<TeamCommentsPage | null> {
      const [permission, page] = await db.batch([
        query('SELECT can_comment, assignment_generation FROM visible_task').bind(...actor, taskId),
        query(`
          SELECT c.id, c.body, c.author_mandate_id AS authorMandateId, m.role AS authorRole,
            i.email AS authorEmail, c.created_at, c.assignment_generation AS assignmentGeneration
          FROM visible_task AS t JOIN team_task_comments AS c ON c.task_id = t.id
          JOIN mandates AS m ON m.id = c.author_mandate_id JOIN identities AS i ON i.subject = m.subject
          WHERE (?6 IS NULL OR (c.created_at, c.id) < (?6, ?7))
          ORDER BY c.created_at DESC, c.id DESC LIMIT ?8
        `).bind(...actor, taskId, cursor.beforeAt ? Date.parse(cursor.beforeAt) / 1000 : null, cursor.beforeId ?? null, limit + 1),
      ])
      if (!permission?.results.length || !page) return null
      const rows = page.results as unknown as CommentRow[]
      const entries = rows.slice(0, limit).map(({ created_at, ...comment }) => ({
        ...comment, createdAt: new Date(created_at * 1000).toISOString(),
      }))
      const last = rows.length > limit ? entries.at(-1) : undefined
      const access = permission.results[0] as { can_comment: number; assignment_generation: number }
      return { canComment: Boolean(access.can_comment), assignmentGeneration: access.assignment_generation, entries,
        next: last ? { at: last.createdAt, id: last.id } : null }
    },

    async addComment(taskId: string, input: TeamCommentCreate) {
      const bindings = [...actor, taskId, input.id, input.body, input.assignmentGeneration] as const
      const inserted = await query(`
        INSERT INTO team_task_comments(id, task_id, author_mandate_id, body, created_at, assignment_generation)
        SELECT ?6, t.id, ?4, ?7, unixepoch(), t.assignment_generation FROM visible_task AS t
        WHERE t.can_comment = 1 AND t.assignment_generation = ?8
        ON CONFLICT(id) DO NOTHING RETURNING id
      `).bind(...bindings).first()
      if (inserted) return 'created'
      const replay = await query(`
        SELECT 1 FROM visible_task AS t JOIN team_task_comments AS c ON c.task_id = t.id
        WHERE c.id = ?6 AND c.author_mandate_id = ?4 AND c.body = ?7
          AND c.assignment_generation = ?8 AND t.assignment_generation = ?8
      `).bind(...bindings).first()
      if (replay) return 'replayed'
      return await query('SELECT 1 FROM visible_task').bind(...actor, taskId).first() ? 'conflict' : 'not_found'
    },
  }
}
