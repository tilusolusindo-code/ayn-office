CREATE TABLE team_task_comments (
  id TEXT PRIMARY KEY NOT NULL,
  task_id TEXT NOT NULL REFERENCES team_tasks(id) ON DELETE CASCADE,
  author_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  body TEXT NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 2000),
  created_at INTEGER NOT NULL
) STRICT;

CREATE INDEX team_task_comments_page ON team_task_comments(task_id, created_at DESC, id DESC);

CREATE TABLE team_task_comment_audit (
  comment_id TEXT PRIMARY KEY NOT NULL REFERENCES team_task_comments(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL REFERENCES team_tasks(id) ON DELETE CASCADE,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  occurred_at INTEGER NOT NULL
) STRICT;

CREATE TABLE team_task_comment_notifications (
  id TEXT PRIMARY KEY NOT NULL DEFAULT ('c' || lower(hex(randomblob(16)))),
  comment_id TEXT NOT NULL UNIQUE REFERENCES team_task_comments(id) ON DELETE CASCADE,
  assignee_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  recipient_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  recipient_subject TEXT NOT NULL REFERENCES identities(subject),
  created_at INTEGER NOT NULL,
  read_at INTEGER
) STRICT;

CREATE INDEX team_comment_notifications_recipient ON team_task_comment_notifications(recipient_subject, created_at DESC, id DESC);

-- A successful append produces the audit and a notice for the other participant, not another task version.
CREATE TRIGGER audit_team_task_comment
AFTER INSERT ON team_task_comments
BEGIN
  INSERT INTO team_task_comment_audit(comment_id, task_id, actor_mandate_id, occurred_at)
    VALUES (NEW.id, NEW.task_id, NEW.author_mandate_id, NEW.created_at);
  INSERT INTO team_task_comment_notifications(comment_id, assignee_mandate_id, recipient_mandate_id, recipient_subject, created_at)
  SELECT NEW.id, assignee.id, recipient.id, recipient.subject, NEW.created_at
  FROM team_tasks AS t
  JOIN active_mandates AS assignee ON assignee.id = t.assignee_mandate_id
  JOIN active_mandates AS parent ON parent.id = assignee.parent_id
  JOIN active_mandates AS author ON author.id = NEW.author_mandate_id
  JOIN active_mandates AS recipient ON recipient.id = CASE WHEN author.id = assignee.id THEN parent.id ELSE assignee.id END
  WHERE t.id = NEW.task_id AND author.id IN (assignee.id, parent.id) AND author.subject <> recipient.subject;
END;

-- Notifications do not transfer with a change of parent and never contain the comment body.
CREATE VIEW visible_team_comment_notifications AS
SELECT n.id, n.recipient_subject, 'task_commented' AS kind, n.created_at, n.read_at,
  assignee.workspace_id, assignee.event_id, assignee.division_id, t.title AS task_title, t.due_at AS task_due_at
FROM team_task_comment_notifications AS n
JOIN team_task_comments AS c ON c.id = n.comment_id
JOIN team_tasks AS t ON t.id = c.task_id AND t.assignee_mandate_id = n.assignee_mandate_id
JOIN active_mandates AS assignee ON assignee.id = n.assignee_mandate_id
JOIN active_mandates AS parent ON parent.id = assignee.parent_id
JOIN active_mandates AS author ON author.id = c.author_mandate_id
JOIN active_mandates AS recipient ON recipient.id = n.recipient_mandate_id AND recipient.subject = n.recipient_subject
WHERE (author.id = assignee.id AND recipient.id = parent.id)
  OR (author.id = parent.id AND recipient.id = assignee.id);
