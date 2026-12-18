CREATE TABLE secretariat_letters (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('incoming','outgoing')),
  reference TEXT NOT NULL,
  letter_date TEXT NOT NULL,
  counterparty TEXT NOT NULL,
  subject TEXT NOT NULL,
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'registered' CHECK (status IN ('registered','assigned','archived')),
  assigned_to TEXT REFERENCES mandates(id),
  instruction TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES mandates(id),
  updated_by TEXT NOT NULL REFERENCES mandates(id),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(workspace_id,id),
  UNIQUE(workspace_id,direction,reference)
) STRICT;

CREATE TABLE secretariat_letter_audit (
  workspace_id TEXT NOT NULL,
  letter_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  assigned_to TEXT REFERENCES mandates(id),
  status TEXT NOT NULL,
  instruction TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  PRIMARY KEY(workspace_id,letter_id,version),
  FOREIGN KEY(workspace_id,letter_id) REFERENCES secretariat_letters(workspace_id,id)
) STRICT;

CREATE TRIGGER secretariat_letter_registered AFTER INSERT ON secretariat_letters
BEGIN
  INSERT INTO secretariat_letter_audit VALUES (NEW.workspace_id,NEW.id,NEW.version,NEW.updated_by,NEW.assigned_to,NEW.status,NEW.instruction,NEW.updated_at);
END;

CREATE TRIGGER secretariat_letter_changed AFTER UPDATE OF version ON secretariat_letters
BEGIN
  INSERT INTO secretariat_letter_audit VALUES (NEW.workspace_id,NEW.id,NEW.version,NEW.updated_by,NEW.assigned_to,NEW.status,NEW.instruction,NEW.updated_at);
END;
