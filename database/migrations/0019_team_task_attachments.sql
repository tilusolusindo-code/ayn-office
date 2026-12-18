CREATE TABLE team_task_attachments (
  id TEXT PRIMARY KEY NOT NULL,
  task_id TEXT NOT NULL REFERENCES team_tasks(id) ON DELETE CASCADE,
  author_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  assignment_generation INTEGER NOT NULL CHECK (assignment_generation >= 1),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  content_type TEXT NOT NULL CHECK (content_type IN ('application/pdf','image/png','image/jpeg','text/plain')),
  size INTEGER NOT NULL CHECK (size BETWEEN 1 AND 5242880),
  digest TEXT NOT NULL CHECK (length(digest) = 64),
  object_key TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
) STRICT;

CREATE INDEX team_task_attachments_task ON team_task_attachments(task_id, created_at, id);

CREATE TABLE team_task_attachment_audit (
  id INTEGER PRIMARY KEY,
  attachment_id TEXT NOT NULL REFERENCES team_task_attachments(id),
  task_id TEXT NOT NULL REFERENCES team_tasks(id),
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  assignment_generation INTEGER NOT NULL CHECK (assignment_generation >= 1),
  action TEXT NOT NULL CHECK (action IN ('uploaded','downloaded')),
  occurred_at INTEGER NOT NULL
) STRICT;

CREATE INDEX team_attachment_audit_task ON team_task_attachment_audit(task_id, occurred_at, id);

CREATE TRIGGER audit_team_task_attachment
AFTER INSERT ON team_task_attachments
BEGIN
  INSERT INTO team_task_attachment_audit(attachment_id, task_id, actor_mandate_id, assignment_generation, action, occurred_at)
    VALUES (NEW.id, NEW.task_id, NEW.author_mandate_id, NEW.assignment_generation, 'uploaded', NEW.created_at);
END;
