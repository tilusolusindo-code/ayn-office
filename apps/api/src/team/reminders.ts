import type { WorkerBindings } from '../env'

// Bounded and idempotent per assignment generation and recipient. No external delivery at V0.3.
export async function runScheduledTeamReminders(env: WorkerBindings) {
  if (!env.DB) return
  const db = env.DB
  const insert = (kind: 'task_due_soon' | 'task_overdue', dueCondition: string) => db.prepare(`
    INSERT INTO team_task_notifications
      (task_id, assignee_mandate_id, assignment_generation, recipient_mandate_id, recipient_subject, kind, version, created_at)
    SELECT t.id, a.id, t.assignment_generation, a.id, a.subject, ?1, 0, unixepoch()
    FROM team_tasks AS t JOIN active_mandates AS a ON a.id = t.assignee_mandate_id
    WHERE t.status IN ('assigned', 'in_progress') AND ${dueCondition}
      AND NOT EXISTS (
        SELECT 1 FROM team_task_notifications AS n
        WHERE n.task_id = t.id AND n.assignee_mandate_id = a.id
          AND n.assignment_generation = t.assignment_generation AND n.recipient_mandate_id = a.id AND n.kind = ?1 AND n.version = 0
      )
    ORDER BY t.due_at, t.id
    LIMIT 50
    ON CONFLICT(task_id, assignment_generation, assignee_mandate_id, recipient_mandate_id, kind, version) DO NOTHING
  `).bind(kind)
  await db.batch([
    insert('task_due_soon', 't.due_at > unixepoch() AND t.due_at <= unixepoch() + 86400'),
    insert('task_overdue', 't.due_at <= unixepoch()'),
  ])
}
