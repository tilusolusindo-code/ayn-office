BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE TABLE team_task_transfers (
  task_id TEXT NOT NULL REFERENCES team_tasks(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version>=2),
  assignment_generation INTEGER NOT NULL CHECK (assignment_generation>=2),
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  previous_assignee_id TEXT NOT NULL REFERENCES mandates(id),
  new_assignee_id TEXT NOT NULL REFERENCES mandates(id),
  previous_status TEXT NOT NULL CHECK (previous_status IN ('assigned','in_progress','submitted')),
  previous_due_at BIGINT NOT NULL,
  new_due_at BIGINT NOT NULL,
  reason TEXT NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
  occurred_at BIGINT NOT NULL,
  PRIMARY KEY(task_id,version),
  UNIQUE(task_id,assignment_generation),
  CHECK (previous_assignee_id<>new_assignee_id AND new_due_at>occurred_at)
);
CREATE FUNCTION record_team_transfer() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,ayn_office AS $$
BEGIN
  UPDATE team_tasks SET assignee_mandate_id=NEW.new_assignee_id,status='assigned',due_at=NEW.new_due_at,
    version=NEW.version,assignment_generation=NEW.assignment_generation,updated_by_mandate_id=NEW.actor_mandate_id
    WHERE id=NEW.task_id;
  INSERT INTO team_task_notifications(task_id,assignee_mandate_id,assignment_generation,recipient_mandate_id,
    recipient_subject,kind,version,created_at)
    SELECT NEW.task_id,a.id,NEW.assignment_generation,a.id,a.subject,'task_reassigned',NEW.version,NEW.occurred_at
    FROM active_mandates a WHERE a.id=NEW.new_assignee_id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER record_team_transfer AFTER INSERT ON team_task_transfers
  FOR EACH ROW EXECUTE FUNCTION record_team_transfer();

CREATE TABLE team_task_comments (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES team_tasks(id) ON DELETE CASCADE,
  author_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  body TEXT NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
  created_at BIGINT NOT NULL,
  assignment_generation INTEGER NOT NULL CHECK (assignment_generation>=1)
);
CREATE INDEX team_task_comments_page ON team_task_comments(task_id,created_at DESC,id DESC);
CREATE TABLE team_task_comment_audit (
  comment_id TEXT PRIMARY KEY REFERENCES team_task_comments(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL REFERENCES team_tasks(id) ON DELETE CASCADE,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  occurred_at BIGINT NOT NULL
);
CREATE TABLE team_task_comment_notifications (
  id TEXT PRIMARY KEY DEFAULT ('c'||replace(pg_catalog.gen_random_uuid()::text,'-','')),
  comment_id TEXT NOT NULL UNIQUE REFERENCES team_task_comments(id) ON DELETE CASCADE,
  assignee_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  recipient_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  recipient_subject TEXT NOT NULL REFERENCES identities(subject),
  created_at BIGINT NOT NULL,
  read_at BIGINT
);
CREATE INDEX team_comment_notifications_recipient ON team_task_comment_notifications(recipient_subject,created_at DESC,id DESC);

CREATE FUNCTION record_team_comment() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,ayn_office AS $$
BEGIN
  INSERT INTO team_task_comment_audit VALUES (NEW.id,NEW.task_id,NEW.author_mandate_id,NEW.created_at);
  INSERT INTO team_task_comment_notifications(comment_id,assignee_mandate_id,recipient_mandate_id,recipient_subject,created_at)
  SELECT NEW.id,a.id,r.id,r.subject,NEW.created_at
  FROM team_tasks t JOIN active_mandates a ON a.id=t.assignee_mandate_id
  JOIN active_mandates p ON p.id=a.parent_id
  JOIN active_mandates author ON author.id=NEW.author_mandate_id
  JOIN active_mandates r ON r.id=CASE WHEN author.id=a.id THEN p.id ELSE a.id END
  WHERE t.id=NEW.task_id AND t.assignment_generation=NEW.assignment_generation
    AND author.id IN (a.id,p.id) AND author.subject<>r.subject;
  RETURN NULL;
END;
$$;
CREATE TRIGGER record_team_comment AFTER INSERT ON team_task_comments
  FOR EACH ROW EXECUTE FUNCTION record_team_comment();

CREATE VIEW visible_team_comment_notifications WITH (security_invoker=true) AS
SELECT n.id,n.recipient_subject,'task_commented'::text AS kind,n.created_at,n.read_at,
  a.workspace_id,a.event_id,a.division_id,t.title AS task_title,t.due_at AS task_due_at
FROM team_task_comment_notifications n JOIN team_task_comments c ON c.id=n.comment_id
JOIN team_tasks t ON t.id=c.task_id AND t.assignee_mandate_id=n.assignee_mandate_id
  AND t.assignment_generation=c.assignment_generation
JOIN active_mandates a ON a.id=n.assignee_mandate_id
JOIN active_mandates p ON p.id=a.parent_id
JOIN active_mandates author ON author.id=c.author_mandate_id
JOIN active_mandates r ON r.id=n.recipient_mandate_id AND r.subject=n.recipient_subject
WHERE (author.id=a.id AND r.id=p.id) OR (author.id=p.id AND r.id=a.id);

CREATE OR REPLACE VIEW visible_team_task_notifications WITH (security_invoker=true) AS
SELECT n.id,n.recipient_subject,n.kind,n.created_at,n.read_at,a.workspace_id,a.event_id,a.division_id,
  t.title AS task_title,t.due_at AS task_due_at
FROM team_task_notifications n JOIN team_tasks t ON t.id=n.task_id AND t.assignee_mandate_id=n.assignee_mandate_id
  AND t.assignment_generation=n.assignment_generation
JOIN active_mandates a ON a.id=n.assignee_mandate_id
JOIN active_mandates r ON r.id=n.recipient_mandate_id AND r.subject=n.recipient_subject
WHERE ((n.kind IN ('task_started','task_submitted') AND r.id=a.parent_id)
  OR (n.kind NOT IN ('task_started','task_submitted') AND r.id=a.id))
AND (n.kind NOT IN ('task_due_soon','task_overdue') OR (t.status IN ('assigned','in_progress') AND (
  (n.kind='task_due_soon' AND t.due_at>epoch_seconds() AND t.due_at<=epoch_seconds()+86400)
  OR (n.kind='task_overdue' AND t.due_at<=epoch_seconds()))));

ALTER TABLE team_task_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_task_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_task_comment_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_task_comment_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON team_task_transfers,team_task_comments,team_task_comment_audit,team_task_comment_notifications,
  visible_team_comment_notifications FROM PUBLIC;
REVOKE ALL ON FUNCTION record_team_transfer(),record_team_comment() FROM PUBLIC;
COMMIT;
