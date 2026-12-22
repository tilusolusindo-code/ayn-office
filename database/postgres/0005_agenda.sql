BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

CREATE TABLE agenda_entries (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT COLLATE "C" NOT NULL,
  owner_subject TEXT NOT NULL REFERENCES identities(subject),
  visibility TEXT NOT NULL CHECK (visibility IN ('office', 'principal')),
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 160),
  location TEXT NOT NULL CHECK (length(location) <= 160),
  notes TEXT NOT NULL CHECK (length(notes) <= 2000),
  starts_at BIGINT NOT NULL,
  ends_at BIGINT NOT NULL CHECK (ends_at > starts_at),
  status TEXT NOT NULL CHECK (status IN ('scheduled', 'cancelled')),
  version BIGINT NOT NULL CHECK (version >= 1),
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  updated_by TEXT NOT NULL REFERENCES identities(subject),
  PRIMARY KEY (workspace_id, id)
);

CREATE INDEX agenda_by_workspace_start ON agenda_entries(workspace_id, starts_at, id);

CREATE TABLE agenda_audit (
  workspace_id TEXT NOT NULL,
  agenda_id TEXT NOT NULL,
  version BIGINT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('created', 'rescheduled', 'updated', 'cancelled')),
  actor_subject TEXT NOT NULL REFERENCES identities(subject),
  occurred_at BIGINT NOT NULL,
  PRIMARY KEY (workspace_id, agenda_id, version),
  FOREIGN KEY (workspace_id, agenda_id) REFERENCES agenda_entries(workspace_id, id)
);

CREATE FUNCTION record_agenda_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
DECLARE activity text;
BEGIN
  IF TG_OP = 'INSERT' THEN activity := 'created';
  ELSIF NEW.status = 'cancelled' THEN activity := 'cancelled';
  ELSIF NEW.starts_at <> OLD.starts_at OR NEW.ends_at <> OLD.ends_at THEN activity := 'rescheduled';
  ELSE activity := 'updated';
  END IF;

  INSERT INTO agenda_audit(workspace_id, agenda_id, version, action, actor_subject, occurred_at)
  VALUES (NEW.workspace_id, NEW.id, NEW.version, activity, NEW.updated_by, NEW.updated_at);
  RETURN NULL;
END;
$$;

CREATE TRIGGER record_agenda_change AFTER INSERT OR UPDATE ON agenda_entries
FOR EACH ROW EXECUTE FUNCTION record_agenda_change();

ALTER TABLE agenda_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE agenda_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON agenda_entries, agenda_audit FROM PUBLIC;
REVOKE ALL ON FUNCTION record_agenda_change() FROM PUBLIC;
COMMIT;
