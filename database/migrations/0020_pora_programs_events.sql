CREATE TABLE pora_programs (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  description TEXT NOT NULL CHECK (length(description) <= 2000),
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','active','completed','cancelled')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  updated_by_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, id)
) STRICT;

CREATE TABLE pora_events (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  program_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  description TEXT NOT NULL CHECK (length(description) <= 2000),
  venue TEXT NOT NULL CHECK (length(venue) <= 160),
  starts_at_ms INTEGER NOT NULL,
  ends_at_ms INTEGER NOT NULL CHECK (ends_at_ms > starts_at_ms),
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','active','completed','cancelled')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  updated_by_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, program_id) REFERENCES pora_programs(workspace_id, id),
  FOREIGN KEY (workspace_id, id) REFERENCES access_events(workspace_id, id)
) STRICT;

CREATE INDEX pora_events_program ON pora_events(workspace_id, program_id, id);

CREATE TABLE pora_program_audit (
  workspace_id TEXT NOT NULL,
  program_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  previous_status TEXT,
  status TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, program_id, version),
  FOREIGN KEY (workspace_id, program_id) REFERENCES pora_programs(workspace_id, id)
) STRICT;

CREATE TABLE pora_event_audit (
  workspace_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  previous_status TEXT,
  status TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, event_id, version),
  FOREIGN KEY (workspace_id, event_id) REFERENCES pora_events(workspace_id, id)
) STRICT;

-- A managed event has exactly one IAM scope; pre-existing access scopes are never claimed implicitly.
CREATE TRIGGER pora_event_scope_create
BEFORE INSERT ON pora_events
BEGIN
  INSERT INTO access_events(workspace_id, id, name) VALUES (NEW.workspace_id, NEW.id, NEW.name);
END;

CREATE TRIGGER pora_program_created
AFTER INSERT ON pora_programs
BEGIN
  INSERT INTO pora_program_audit VALUES (NEW.workspace_id, NEW.id, NEW.version, NEW.created_by_mandate_id, NULL, NEW.status, NEW.created_at);
END;

CREATE TRIGGER pora_program_updated
AFTER UPDATE ON pora_programs
BEGIN
  INSERT INTO pora_program_audit VALUES (NEW.workspace_id, NEW.id, NEW.version, NEW.updated_by_mandate_id, OLD.status, NEW.status, NEW.updated_at);
END;

CREATE TRIGGER pora_event_created
AFTER INSERT ON pora_events
BEGIN
  INSERT INTO pora_event_audit VALUES (NEW.workspace_id, NEW.id, NEW.version, NEW.created_by_mandate_id, NULL, NEW.status, NEW.created_at);
END;

CREATE TRIGGER pora_event_updated
AFTER UPDATE ON pora_events
BEGIN
  UPDATE access_events SET name = NEW.name WHERE workspace_id = NEW.workspace_id AND id = NEW.id;
  INSERT INTO pora_event_audit VALUES (NEW.workspace_id, NEW.id, NEW.version, NEW.updated_by_mandate_id, OLD.status, NEW.status, NEW.updated_at);
END;
