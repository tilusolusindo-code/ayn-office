CREATE TABLE finance_budget_lines (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  event_id TEXT,
  label TEXT NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 160),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 100000),
  unit_price_idr INTEGER NOT NULL CHECK (unit_price_idr BETWEEN 1 AND 1000000000000),
  submitted_by TEXT NOT NULL REFERENCES mandates(id),
  updated_by TEXT NOT NULL REFERENCES mandates(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at INTEGER NOT NULL,
  CHECK (quantity * unit_price_idr <= 1000000000000),
  PRIMARY KEY (workspace_id,id),
  FOREIGN KEY (workspace_id,event_id) REFERENCES pora_events(workspace_id,id)
) STRICT;

CREATE INDEX finance_budget_book ON finance_budget_lines(workspace_id,event_id,id);

CREATE TABLE finance_budget_audit (
  workspace_id TEXT NOT NULL,
  line_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  status TEXT NOT NULL,
  note TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id,line_id,version),
  FOREIGN KEY (workspace_id,line_id) REFERENCES finance_budget_lines(workspace_id,id)
) STRICT;

CREATE TRIGGER finance_budget_submitted AFTER INSERT ON finance_budget_lines
BEGIN
  INSERT INTO finance_budget_audit VALUES (NEW.workspace_id,NEW.id,NEW.version,NEW.updated_by,NEW.status,NEW.note,NEW.updated_at);
END;

CREATE TRIGGER finance_budget_decided AFTER UPDATE OF status ON finance_budget_lines
WHEN NEW.status <> OLD.status
BEGIN
  INSERT INTO finance_budget_audit VALUES (NEW.workspace_id,NEW.id,NEW.version,NEW.updated_by,NEW.status,NEW.note,NEW.updated_at);
END;
