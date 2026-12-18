CREATE TABLE pora_division_audit (
  workspace_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  division_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  previous_name TEXT,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  occurred_at INTEGER NOT NULL,
  CHECK ((version = 1) = (previous_name IS NULL)),
  PRIMARY KEY (workspace_id, event_id, division_id, version),
  FOREIGN KEY (workspace_id, event_id) REFERENCES pora_events(workspace_id, id),
  FOREIGN KEY (workspace_id, event_id, division_id) REFERENCES access_divisions(workspace_id, event_id, id)
) STRICT;

CREATE TRIGGER pora_division_created
BEFORE INSERT ON pora_division_audit
WHEN NEW.version = 1
BEGIN
  INSERT INTO access_divisions (workspace_id, event_id, id, name)
  VALUES (NEW.workspace_id, NEW.event_id, NEW.division_id, NEW.name);
END;

CREATE TRIGGER pora_division_renamed
AFTER INSERT ON pora_division_audit
WHEN NEW.version > 1
BEGIN
  UPDATE access_divisions SET name = NEW.name
  WHERE workspace_id = NEW.workspace_id AND event_id = NEW.event_id AND id = NEW.division_id;
END;
