CREATE TABLE team_tasks (
  id TEXT PRIMARY KEY NOT NULL,
  assignee_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  created_by_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  updated_by_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  description TEXT NOT NULL CHECK (length(description) <= 2000),
  due_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned', 'in_progress', 'submitted', 'completed')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at INTEGER NOT NULL,
  CHECK (due_at > created_at)
) STRICT;

CREATE INDEX team_tasks_assignee ON team_tasks(assignee_mandate_id, created_at DESC, id DESC);

CREATE VIEW team_task_transitions(can_review, previous_status, next_status) AS VALUES
  (0, 'assigned', 'in_progress'),
  (0, 'in_progress', 'submitted'),
  (1, 'submitted', 'in_progress'),
  (1, 'submitted', 'completed');

CREATE TABLE team_task_audit (
  task_id TEXT NOT NULL REFERENCES team_tasks(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  previous_status TEXT,
  status TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  PRIMARY KEY (task_id, version)
) STRICT;

CREATE TRIGGER audit_team_task_created
AFTER INSERT ON team_tasks
BEGIN
  INSERT INTO team_task_audit (task_id, version, actor_mandate_id, status, occurred_at)
    VALUES (NEW.id, NEW.version, NEW.created_by_mandate_id, NEW.status, NEW.created_at);
END;

CREATE TRIGGER audit_team_task_status
AFTER UPDATE OF status ON team_tasks
WHEN OLD.status <> NEW.status
BEGIN
  INSERT INTO team_task_audit (task_id, version, actor_mandate_id, previous_status, status, occurred_at)
    VALUES (NEW.id, NEW.version, NEW.updated_by_mandate_id, OLD.status, NEW.status, unixepoch());
END;
