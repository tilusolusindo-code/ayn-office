import type {TransactionClient} from '../access/postgres-delegation'

/** Produces at most 50 notices per category and invocation; no external delivery. */
export async function runPostgresTeamReminders(db:TransactionClient) {
  return db.transaction(async tx=>{
    for (const kind of ['task_due_soon','task_overdue'] as const) {
      await tx.query(`
        INSERT INTO ayn_office.team_task_notifications(task_id,assignee_mandate_id,assignment_generation,
          recipient_mandate_id,recipient_subject,kind,version,created_at)
        SELECT t.id,a.id,t.assignment_generation,a.id,a.subject,$1,0,ayn_office.epoch_seconds()
        FROM ayn_office.team_tasks t JOIN ayn_office.active_mandates a ON a.id=t.assignee_mandate_id
        WHERE t.status IN ('assigned','in_progress') AND (
          ($1='task_due_soon' AND t.due_at>ayn_office.epoch_seconds() AND t.due_at<=ayn_office.epoch_seconds()+86400)
          OR ($1='task_overdue' AND t.due_at<=ayn_office.epoch_seconds()))
          AND NOT EXISTS (
            SELECT 1 FROM ayn_office.team_task_notifications n
            WHERE n.task_id=t.id AND n.assignee_mandate_id=a.id AND n.assignment_generation=t.assignment_generation
              AND n.recipient_mandate_id=a.id AND n.kind=$1 AND n.version=0
          )
        ORDER BY t.due_at,t.id COLLATE "C" LIMIT 50
        ON CONFLICT(task_id,assignment_generation,assignee_mandate_id,recipient_mandate_id,kind,version) DO NOTHING`,[kind])
    }
  })
}
