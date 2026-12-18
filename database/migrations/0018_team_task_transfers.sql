-- A generation identifies one assignment period, including repeated assignment to the same mandate.
ALTER TABLE team_tasks ADD COLUMN assignment_generation INTEGER NOT NULL DEFAULT 1 CHECK (assignment_generation >= 1);

ALTER TABLE team_task_comments ADD COLUMN assignment_generation INTEGER NOT NULL DEFAULT 1 CHECK (assignment_generation >= 1);

DROP VIEW visible_team_task_notifications;

DROP TRIGGER notify_team_task_audit;

DROP INDEX team_task_notifications_inbox;

ALTER TABLE team_task_notifications RENAME TO team_task_notifications_previous;

CREATE TABLE team_task_notifications (
  id TEXT PRIMARY KEY NOT NULL DEFAULT ('t' || lower(hex(randomblob(16)))),
  task_id TEXT NOT NULL REFERENCES team_tasks(id) ON DELETE CASCADE,
  assignee_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  assignment_generation INTEGER NOT NULL CHECK (assignment_generation >= 1),
  recipient_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  recipient_subject TEXT NOT NULL REFERENCES identities(subject),
  kind TEXT NOT NULL CHECK (kind IN ('task_assigned', 'task_started', 'task_submitted', 'task_returned', 'task_completed', 'task_due_soon', 'task_overdue', 'task_reassigned')),
  version INTEGER NOT NULL CHECK (
    (kind IN ('task_due_soon', 'task_overdue') AND version = 0)
    OR (kind NOT IN ('task_due_soon', 'task_overdue') AND version >= 1)
  ),
  created_at INTEGER NOT NULL,
  read_at INTEGER,
  UNIQUE (task_id, assignment_generation, assignee_mandate_id, recipient_mandate_id, kind, version)
) STRICT;

INSERT INTO team_task_notifications(id, task_id, assignee_mandate_id, assignment_generation, recipient_mandate_id,
  recipient_subject, kind, version, created_at, read_at)
SELECT id, task_id, assignee_mandate_id, 1, recipient_mandate_id, recipient_subject, kind, version, created_at, read_at
FROM team_task_notifications_previous;

DROP TABLE team_task_notifications_previous;

CREATE INDEX team_task_notifications_inbox ON team_task_notifications(recipient_subject, created_at DESC, id DESC);

-- Transfer has its own audit row, including when assigned -> assigned or submitted -> assigned.
DROP TRIGGER audit_team_task_status;

CREATE TRIGGER audit_team_task_status
AFTER UPDATE OF status ON team_tasks
WHEN OLD.status <> NEW.status AND OLD.assignment_generation = NEW.assignment_generation
BEGIN
  INSERT INTO team_task_audit (task_id, version, actor_mandate_id, previous_status, status, occurred_at)
    VALUES (NEW.id, NEW.version, NEW.updated_by_mandate_id, OLD.status, NEW.status, unixepoch());
END;

CREATE TRIGGER notify_team_task_audit
AFTER INSERT ON team_task_audit
BEGIN
  INSERT INTO team_task_notifications (task_id, assignee_mandate_id, assignment_generation, recipient_mandate_id, recipient_subject, kind, version, created_at)
  SELECT t.id, a.id, t.assignment_generation, recipient.id, recipient.subject,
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

CREATE TABLE team_task_transfers (
  task_id TEXT NOT NULL REFERENCES team_tasks(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 2),
  assignment_generation INTEGER NOT NULL CHECK (assignment_generation >= 2),
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  previous_assignee_id TEXT NOT NULL REFERENCES mandates(id),
  new_assignee_id TEXT NOT NULL REFERENCES mandates(id),
  previous_status TEXT NOT NULL CHECK (previous_status IN ('assigned', 'in_progress', 'submitted')),
  previous_due_at INTEGER NOT NULL,
  new_due_at INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 1000),
  occurred_at INTEGER NOT NULL,
  PRIMARY KEY (task_id, version),
  UNIQUE (task_id, assignment_generation),
  CHECK (previous_assignee_id <> new_assignee_id AND new_due_at > occurred_at)
) STRICT;

-- The audit insert, reassignment, optimistic lock and new recipient notification are atomic.
CREATE TRIGGER apply_team_task_transfer
AFTER INSERT ON team_task_transfers
BEGIN
  UPDATE team_tasks SET assignee_mandate_id = NEW.new_assignee_id, status = 'assigned',
    due_at = NEW.new_due_at, version = NEW.version, assignment_generation = NEW.assignment_generation,
    updated_by_mandate_id = NEW.actor_mandate_id
  WHERE id = NEW.task_id;
  INSERT INTO team_task_notifications(task_id, assignee_mandate_id, assignment_generation, recipient_mandate_id,
    recipient_subject, kind, version, created_at)
  SELECT NEW.task_id, a.id, NEW.assignment_generation, a.id, a.subject, 'task_reassigned', NEW.version, NEW.occurred_at
  FROM active_mandates AS a WHERE a.id = NEW.new_assignee_id;
END;

CREATE VIEW visible_team_task_notifications AS
SELECT n.id, n.recipient_subject, n.kind, n.created_at, n.read_at,
  a.workspace_id, a.event_id, a.division_id, t.title AS task_title, t.due_at AS task_due_at
FROM team_task_notifications AS n
JOIN team_tasks AS t ON t.id = n.task_id AND t.assignee_mandate_id = n.assignee_mandate_id
  AND t.assignment_generation = n.assignment_generation
JOIN active_mandates AS a ON a.id = n.assignee_mandate_id
JOIN active_mandates AS r ON r.id = n.recipient_mandate_id AND r.subject = n.recipient_subject
WHERE (
  (n.kind IN ('task_started', 'task_submitted') AND r.id = a.parent_id)
  OR (n.kind NOT IN ('task_started', 'task_submitted') AND r.id = a.id)
)
AND (
  n.kind NOT IN ('task_due_soon', 'task_overdue')
  OR (t.status IN ('assigned', 'in_progress') AND
    ((n.kind = 'task_due_soon' AND t.due_at > unixepoch() AND t.due_at <= unixepoch() + 86400)
    OR (n.kind = 'task_overdue' AND t.due_at <= unixepoch())))
);

DROP VIEW visible_team_comment_notifications;

CREATE VIEW visible_team_comment_notifications AS
SELECT n.id, n.recipient_subject, 'task_commented' AS kind, n.created_at, n.read_at,
  assignee.workspace_id, assignee.event_id, assignee.division_id, t.title AS task_title, t.due_at AS task_due_at
FROM team_task_comment_notifications AS n
JOIN team_task_comments AS c ON c.id = n.comment_id
JOIN team_tasks AS t ON t.id = c.task_id AND t.assignee_mandate_id = n.assignee_mandate_id
  AND t.assignment_generation = c.assignment_generation
JOIN active_mandates AS assignee ON assignee.id = n.assignee_mandate_id
JOIN active_mandates AS parent ON parent.id = assignee.parent_id
JOIN active_mandates AS author ON author.id = c.author_mandate_id
JOIN active_mandates AS recipient ON recipient.id = n.recipient_mandate_id AND recipient.subject = n.recipient_subject
WHERE (author.id = assignee.id AND recipient.id = parent.id)
  OR (author.id = parent.id AND recipient.id = assignee.id);
