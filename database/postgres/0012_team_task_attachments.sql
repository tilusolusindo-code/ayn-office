BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

CREATE TABLE team_tasks (
  id TEXT PRIMARY KEY,
  assignee_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  created_by_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  updated_by_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  description TEXT NOT NULL CHECK (length(description) <= 2000),
  due_at BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned','in_progress','submitted','completed')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at BIGINT NOT NULL,
  assignment_generation INTEGER NOT NULL DEFAULT 1 CHECK (assignment_generation >= 1),
  CHECK (due_at > created_at)
);
CREATE INDEX team_tasks_assignee ON team_tasks(assignee_mandate_id,created_at DESC,id DESC);

CREATE TABLE team_task_audit (
  task_id TEXT NOT NULL REFERENCES team_tasks(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  previous_status TEXT,
  status TEXT NOT NULL,
  occurred_at BIGINT NOT NULL,
  PRIMARY KEY (task_id,version)
);

CREATE FUNCTION record_team_task() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    INSERT INTO team_task_audit(task_id,version,actor_mandate_id,status,occurred_at)
      VALUES (NEW.id,NEW.version,NEW.created_by_mandate_id,NEW.status,NEW.created_at);
  ELSIF OLD.status<>NEW.status AND OLD.assignment_generation=NEW.assignment_generation THEN
    INSERT INTO team_task_audit(task_id,version,actor_mandate_id,previous_status,status,occurred_at)
      VALUES (NEW.id,NEW.version,NEW.updated_by_mandate_id,OLD.status,NEW.status,epoch_seconds());
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER record_team_task
  AFTER INSERT OR UPDATE OF status ON team_tasks FOR EACH ROW EXECUTE FUNCTION record_team_task();

CREATE TABLE team_task_attachments (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES team_tasks(id) ON DELETE CASCADE,
  author_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  assignment_generation INTEGER NOT NULL CHECK (assignment_generation >= 1),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  content_type TEXT NOT NULL CHECK (content_type IN ('application/pdf','image/png','image/jpeg','text/plain')),
  size INTEGER NOT NULL CHECK (size BETWEEN 1 AND 5242880),
  digest TEXT NOT NULL CHECK (length(digest)=64),
  object_key TEXT NOT NULL UNIQUE,
  created_at BIGINT NOT NULL
);
CREATE INDEX team_task_attachments_task ON team_task_attachments(task_id,created_at,id);

CREATE TABLE team_task_attachment_audit (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  attachment_id TEXT NOT NULL REFERENCES team_task_attachments(id),
  task_id TEXT NOT NULL REFERENCES team_tasks(id),
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  assignment_generation INTEGER NOT NULL CHECK (assignment_generation >= 1),
  action TEXT NOT NULL CHECK (action IN ('uploaded','downloaded')),
  occurred_at BIGINT NOT NULL
);
CREATE INDEX team_attachment_audit_task ON team_task_attachment_audit(task_id,occurred_at,id);

CREATE FUNCTION record_team_attachment() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
BEGIN
  INSERT INTO team_task_attachment_audit(attachment_id,task_id,actor_mandate_id,assignment_generation,action,occurred_at)
    VALUES (NEW.id,NEW.task_id,NEW.author_mandate_id,NEW.assignment_generation,'uploaded',NEW.created_at);
  RETURN NULL;
END;
$$;
CREATE TRIGGER record_team_attachment
  AFTER INSERT ON team_task_attachments FOR EACH ROW EXECUTE FUNCTION record_team_attachment();

ALTER TABLE team_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_task_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_task_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_task_attachment_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON team_tasks,team_task_audit,team_task_attachments,team_task_attachment_audit FROM PUBLIC;
REVOKE ALL ON FUNCTION record_team_task(),record_team_attachment() FROM PUBLIC;
COMMIT;
