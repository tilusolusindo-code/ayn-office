CREATE TABLE finance_entries (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  event_id TEXT,
  direction TEXT NOT NULL CHECK (direction IN ('income','expense')),
  amount_idr INTEGER NOT NULL CHECK (amount_idr BETWEEN 1 AND 1000000000000),
  occurred_on TEXT NOT NULL,
  memo TEXT NOT NULL CHECK (length(trim(memo)) BETWEEN 1 AND 200),
  submitted_by TEXT NOT NULL REFERENCES mandates(id),
  updated_by TEXT NOT NULL REFERENCES mandates(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','reconciled')),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id,id),
  FOREIGN KEY (workspace_id,event_id) REFERENCES pora_events(workspace_id,id)
) STRICT;

CREATE INDEX finance_entries_book ON finance_entries(workspace_id,event_id,id);

CREATE TABLE finance_entry_audit (
  workspace_id TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  status TEXT NOT NULL,
  note TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id,entry_id,version),
  FOREIGN KEY (workspace_id,entry_id) REFERENCES finance_entries(workspace_id,id)
) STRICT;

CREATE TRIGGER finance_entry_submitted AFTER INSERT ON finance_entries
BEGIN
  INSERT INTO finance_entry_audit VALUES (NEW.workspace_id,NEW.id,NEW.version,NEW.updated_by,NEW.status,NEW.note,NEW.updated_at);
END;

CREATE TRIGGER finance_entry_advanced AFTER UPDATE OF status ON finance_entries
WHEN NEW.status <> OLD.status
BEGIN
  INSERT INTO finance_entry_audit VALUES (NEW.workspace_id,NEW.id,NEW.version,NEW.updated_by,NEW.status,NEW.note,NEW.updated_at);
END;
