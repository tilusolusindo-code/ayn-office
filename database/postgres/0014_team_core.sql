BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE VIEW team_task_transitions(can_review,previous_status,next_status,position) WITH (security_invoker=true) AS VALUES
  (0,'assigned','in_progress',1),(0,'in_progress','submitted',2),
  (1,'submitted','in_progress',3),(1,'submitted','completed',4);

CREATE TABLE team_task_checklist (
  task_id TEXT NOT NULL REFERENCES team_tasks(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  label TEXT NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 160),
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open','done','removed')),
  created_version INTEGER NOT NULL CHECK (created_version>=2),
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  PRIMARY KEY(task_id,id)
);
CREATE INDEX team_checklist_task_state ON team_task_checklist(task_id,state,created_version,id);

CREATE TABLE team_checklist_audit (
  task_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  previous_state TEXT CHECK (previous_state IN ('open','done')),
  state TEXT NOT NULL CHECK (state IN ('open','done','removed')),
  occurred_at BIGINT NOT NULL,
  PRIMARY KEY(task_id,version),
  FOREIGN KEY(task_id,item_id) REFERENCES team_task_checklist(task_id,id) ON DELETE CASCADE
);

CREATE FUNCTION record_team_checklist() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,ayn_office AS $$
DECLARE next_version integer;
BEGIN
  UPDATE team_tasks SET version=version+1,updated_by_mandate_id=NEW.actor_mandate_id
    WHERE id=NEW.task_id RETURNING version INTO STRICT next_version;
  INSERT INTO team_checklist_audit(task_id,item_id,version,actor_mandate_id,previous_state,state,occurred_at)
    VALUES(NEW.task_id,NEW.id,next_version,NEW.actor_mandate_id,
      CASE WHEN TG_OP='UPDATE' THEN OLD.state END,NEW.state,epoch_seconds());
  RETURN NULL;
END;
$$;
CREATE TRIGGER record_team_checklist_created AFTER INSERT ON team_task_checklist
  FOR EACH ROW EXECUTE FUNCTION record_team_checklist();
CREATE TRIGGER record_team_checklist_updated AFTER UPDATE OF state ON team_task_checklist
  FOR EACH ROW WHEN (OLD.state<>NEW.state) EXECUTE FUNCTION record_team_checklist();

CREATE TABLE team_task_notifications (
  id TEXT PRIMARY KEY DEFAULT ('t'||replace(pg_catalog.gen_random_uuid()::text,'-','')),
  task_id TEXT NOT NULL REFERENCES team_tasks(id) ON DELETE CASCADE,
  assignee_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  assignment_generation INTEGER NOT NULL CHECK (assignment_generation>=1),
  recipient_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  recipient_subject TEXT NOT NULL REFERENCES identities(subject),
  kind TEXT NOT NULL CHECK (kind IN ('task_assigned','task_started','task_submitted','task_returned',
    'task_completed','task_due_soon','task_overdue','task_reassigned')),
  version INTEGER NOT NULL CHECK (
    (kind IN ('task_due_soon','task_overdue') AND version=0)
    OR (kind NOT IN ('task_due_soon','task_overdue') AND version>=1)
  ),
  created_at BIGINT NOT NULL,
  read_at BIGINT,
  UNIQUE(task_id,assignment_generation,assignee_mandate_id,recipient_mandate_id,kind,version)
);
CREATE INDEX team_task_notifications_inbox ON team_task_notifications(recipient_subject,created_at DESC,id DESC);
CREATE INDEX team_tasks_reminders ON team_tasks(status,due_at,id);

CREATE FUNCTION record_team_task_notification() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,ayn_office AS $$
BEGIN
  INSERT INTO team_task_notifications(task_id,assignee_mandate_id,assignment_generation,recipient_mandate_id,
    recipient_subject,kind,version,created_at)
  SELECT t.id,a.id,t.assignment_generation,r.id,r.subject,
    CASE WHEN NEW.previous_status IS NULL THEN 'task_assigned'
      WHEN NEW.previous_status='assigned' THEN 'task_started'
      WHEN NEW.status='submitted' THEN 'task_submitted'
      WHEN NEW.status='in_progress' THEN 'task_returned'
      WHEN NEW.status='completed' THEN 'task_completed' END,NEW.version,NEW.occurred_at
  FROM team_tasks t JOIN active_mandates a ON a.id=t.assignee_mandate_id
  JOIN active_mandates r ON r.id=CASE
    WHEN (NEW.previous_status='assigned' AND NEW.status='in_progress') OR NEW.status='submitted'
    THEN a.parent_id ELSE a.id END
  WHERE t.id=NEW.task_id AND (
    (NEW.previous_status IS NULL AND NEW.status='assigned')
    OR (NEW.previous_status='assigned' AND NEW.status='in_progress')
    OR (NEW.previous_status='in_progress' AND NEW.status='submitted')
    OR (NEW.previous_status='submitted' AND NEW.status IN ('in_progress','completed')))
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END;
$$;
CREATE TRIGGER record_team_task_notification AFTER INSERT ON team_task_audit
  FOR EACH ROW EXECUTE FUNCTION record_team_task_notification();

CREATE VIEW visible_team_task_notifications WITH (security_invoker=true) AS
SELECT n.id,n.recipient_subject,n.kind,n.created_at,n.read_at,a.workspace_id,a.event_id,a.division_id,
  t.title AS task_title,t.due_at AS task_due_at
FROM team_task_notifications n JOIN team_tasks t ON t.id=n.task_id AND t.assignee_mandate_id=n.assignee_mandate_id
  AND t.assignment_generation=n.assignment_generation
JOIN active_mandates a ON a.id=n.assignee_mandate_id
JOIN active_mandates r ON r.id=n.recipient_mandate_id AND r.subject=n.recipient_subject
WHERE ((n.kind IN ('task_started','task_submitted') AND r.id=a.parent_id)
  OR (n.kind NOT IN ('task_started','task_submitted') AND r.id=a.id))
AND (n.kind NOT IN ('task_due_soon','task_overdue') OR (t.status IN ('assigned','in_progress') AND (
  (n.kind='task_due_soon' AND t.due_at>epoch_seconds()) OR (n.kind='task_overdue' AND t.due_at<=epoch_seconds()))));

ALTER TABLE team_task_checklist ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_checklist_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_task_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON team_task_transitions,team_task_checklist,team_checklist_audit,team_task_notifications,visible_team_task_notifications FROM PUBLIC;
REVOKE ALL ON FUNCTION record_team_checklist(),record_team_task_notification() FROM PUBLIC;
COMMIT;
