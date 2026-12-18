CREATE TABLE team_task_notifications (
  id TEXT PRIMARY KEY NOT NULL DEFAULT ('t' || lower(hex(randomblob(16)))),
  task_id TEXT NOT NULL REFERENCES team_tasks(id) ON DELETE CASCADE,
  assignee_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  recipient_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  recipient_subject TEXT NOT NULL REFERENCES identities(subject),
  kind TEXT NOT NULL CHECK (kind IN ('task_assigned', 'task_started', 'task_submitted', 'task_returned', 'task_completed', 'task_due_soon', 'task_overdue')),
  version INTEGER NOT NULL CHECK (
    (kind IN ('task_due_soon', 'task_overdue') AND version = 0)
    OR (kind NOT IN ('task_due_soon', 'task_overdue') AND version >= 1)
  ),
  created_at INTEGER NOT NULL,
  read_at INTEGER,
  UNIQUE (task_id, assignee_mandate_id, recipient_mandate_id, kind, version)
) STRICT;

CREATE INDEX team_task_notifications_inbox ON team_task_notifications(recipient_subject, created_at DESC, id DESC);

CREATE INDEX team_tasks_reminders ON team_tasks(status, due_at, id);

-- Task audit and notification insertion share the same statement/transaction.
CREATE TRIGGER notify_team_task_audit
AFTER INSERT ON team_task_audit
BEGIN
  INSERT INTO team_task_notifications (task_id, assignee_mandate_id, recipient_mandate_id, recipient_subject, kind, version, created_at)
  SELECT t.id, a.id, recipient.id, recipient.subject,
    CASE
      WHEN NEW.previous_status IS NULL AND NEW.status = 'assigned' THEN 'task_assigned'
      WHEN NEW.previous_status = 'assigned' AND NEW.status = 'in_progress' THEN 'task_started'
      WHEN NEW.status = 'submitted' THEN 'task_submitted'
      WHEN NEW.previous_status = 'submitted' AND NEW.status = 'in_progress' THEN 'task_returned'
      WHEN NEW.status = 'completed' THEN 'task_completed'
    END, NEW.version, NEW.occurred_at
  FROM team_tasks AS t
  JOIN active_mandates AS a ON a.id = t.assignee_mandate_id
  JOIN active_mandates AS recipient ON recipient.id = CASE
    WHEN (NEW.previous_status = 'assigned' AND NEW.status = 'in_progress') OR NEW.status = 'submitted'
    THEN a.parent_id ELSE a.id END
  WHERE t.id = NEW.task_id AND (
    (NEW.previous_status IS NULL AND NEW.status = 'assigned')
    OR (NEW.previous_status = 'assigned' AND NEW.status = 'in_progress')
    OR (NEW.previous_status = 'in_progress' AND NEW.status = 'submitted')
    OR (NEW.previous_status = 'submitted' AND NEW.status IN ('in_progress', 'completed'))
  );
END;

-- Evaluate the current task and both mandates when reading, never just the stored recipient.
CREATE VIEW visible_team_task_notifications AS
SELECT n.id, n.recipient_subject, n.kind, n.created_at, n.read_at,
  a.workspace_id, a.event_id, a.division_id, t.title AS task_title, t.due_at AS task_due_at
FROM team_task_notifications AS n
JOIN team_tasks AS t ON t.id = n.task_id AND t.assignee_mandate_id = n.assignee_mandate_id
JOIN active_mandates AS a ON a.id = n.assignee_mandate_id
JOIN active_mandates AS r ON r.id = n.recipient_mandate_id AND r.subject = n.recipient_subject
WHERE (
  (n.kind IN ('task_started', 'task_submitted') AND r.id = a.parent_id)
  OR (n.kind NOT IN ('task_started', 'task_submitted') AND r.id = a.id)
)
AND (
  n.kind NOT IN ('task_due_soon', 'task_overdue')
  OR (t.status IN ('assigned', 'in_progress') AND
    ((n.kind = 'task_due_soon' AND t.due_at > unixepoch())
    OR (n.kind = 'task_overdue' AND t.due_at <= unixepoch())))
);
