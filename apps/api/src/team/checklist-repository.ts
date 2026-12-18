import { teamChecklistMaxItems } from '@ayn/contracts'
import type { TeamChecklistChange, TeamChecklistCreate } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import { teamPermissions } from './scope'

export function checklistRepository(db: D1Database, actor: readonly [string, string, string, string]) {
  const query = (sql: string) => db.prepare(teamPermissions + sql)

  async function visible(taskId: string) {
    return await query(`
      SELECT 1 FROM permitted AS p JOIN team_tasks AS t ON t.assignee_mandate_id = p.id WHERE t.id = ?5
    `).bind(...actor, taskId).first()
  }

  return {
    async addChecklistItem(taskId: string, input: TeamChecklistCreate) {
      const created = await query(`
        INSERT INTO team_task_checklist (task_id, id, label, created_version, actor_mandate_id)
        SELECT t.id, ?6, ?7, t.version + 1, ?4
        FROM permitted AS p JOIN active_mandates AS m ON m.id = p.id
        JOIN team_tasks AS t ON t.assignee_mandate_id = p.id
        WHERE t.id = ?5 AND p.can_review = 1 AND t.version = ?8 AND t.status IN ('assigned', 'in_progress')
          AND (SELECT count(*) FROM team_task_checklist WHERE task_id = t.id AND state <> 'removed') < ?9
        ON CONFLICT(task_id, id) DO NOTHING RETURNING id
      `).bind(...actor, taskId, input.id, input.label, input.version, teamChecklistMaxItems).first()
      if (created) return 'created'
      return await visible(taskId) ? 'conflict' : 'not_found'
    },

    async changeChecklistItem(taskId: string, itemId: string, input: TeamChecklistChange) {
      const nextState = input.action === 'complete' ? 'done' : input.action === 'reopen' ? 'open' : 'removed'
      const updated = await query(`
        UPDATE team_task_checklist SET state = ?8, actor_mandate_id = ?4
        WHERE task_id = ?5 AND id = ?6 AND state <> 'removed' AND state <> ?8 AND EXISTS (
          SELECT 1 FROM permitted AS p JOIN active_mandates AS m ON m.id = p.id
          JOIN team_tasks AS t ON t.assignee_mandate_id = p.id
          WHERE t.id = ?5 AND t.version = ?7 AND (
            (?8 = 'removed' AND p.can_review = 1 AND t.status IN ('assigned', 'in_progress'))
            OR (?8 IN ('open', 'done') AND p.can_review = 0 AND t.status = 'in_progress')
          )
        )
        RETURNING id
      `).bind(...actor, taskId, itemId, input.version, nextState).first()
      if (updated) return 'updated'
      return await visible(taskId) ? 'conflict' : 'not_found'
    },
  }
}
