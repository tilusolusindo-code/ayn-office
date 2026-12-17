CREATE TABLE agenda_entries (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  owner_subject TEXT NOT NULL REFERENCES identities(subject),
  visibility TEXT NOT NULL CHECK (visibility IN ('office', 'principal')),
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 160),
  location TEXT NOT NULL CHECK (length(location) <= 160),
  notes TEXT NOT NULL CHECK (length(notes) <= 2000),
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL CHECK (ends_at > starts_at),
  status TEXT NOT NULL CHECK (status IN ('scheduled', 'cancelled')),
  version INTEGER NOT NULL CHECK (version >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL REFERENCES identities(subject),
  PRIMARY KEY (workspace_id, id)
) STRICT;

CREATE INDEX agenda_by_workspace_start ON agenda_entries(workspace_id, starts_at, id);

CREATE TABLE agenda_audit (
  workspace_id TEXT NOT NULL,
  agenda_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('created', 'rescheduled', 'updated', 'cancelled')),
  actor_subject TEXT NOT NULL REFERENCES identities(subject),
  occurred_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, agenda_id, version),
  FOREIGN KEY (workspace_id, agenda_id) REFERENCES agenda_entries(workspace_id, id)
) STRICT;

CREATE TRIGGER audit_agenda_create
AFTER INSERT ON agenda_entries
BEGIN
  INSERT INTO agenda_audit VALUES (NEW.workspace_id, NEW.id, NEW.version, 'created', NEW.updated_by, NEW.updated_at);
END;

CREATE TRIGGER audit_agenda_change
AFTER UPDATE ON agenda_entries
BEGIN
  INSERT INTO agenda_audit VALUES (
    NEW.workspace_id, NEW.id, NEW.version,
    CASE
      WHEN NEW.status = 'cancelled' THEN 'cancelled'
      WHEN NEW.starts_at <> OLD.starts_at OR NEW.ends_at <> OLD.ends_at THEN 'rescheduled'
      ELSE 'updated'
    END,
    NEW.updated_by, NEW.updated_at
  );
END;
