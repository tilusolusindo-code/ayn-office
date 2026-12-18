ALTER TABLE finance_budget_lines ADD COLUMN program_id TEXT CHECK (program_id IS NULL OR event_id IS NULL);

ALTER TABLE finance_budget_lines ADD COLUMN division_id TEXT CHECK (division_id IS NULL OR (event_id IS NOT NULL AND program_id IS NULL));

ALTER TABLE finance_entries ADD COLUMN division_id TEXT CHECK (division_id IS NULL OR (event_id IS NOT NULL AND direction='expense'));

CREATE INDEX finance_budget_program ON finance_budget_lines(workspace_id,program_id,id) WHERE program_id IS NOT NULL;

CREATE INDEX finance_budget_division ON finance_budget_lines(workspace_id,event_id,division_id,id) WHERE division_id IS NOT NULL;

CREATE INDEX finance_entries_division ON finance_entries(workspace_id,event_id,division_id) WHERE division_id IS NOT NULL;

CREATE TRIGGER finance_budget_scope_insert
BEFORE INSERT ON finance_budget_lines
WHEN (NEW.program_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM pora_programs WHERE workspace_id=NEW.workspace_id AND id=NEW.program_id
)) OR (NEW.division_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM access_divisions WHERE workspace_id=NEW.workspace_id AND event_id=NEW.event_id AND id=NEW.division_id
))
BEGIN
  SELECT RAISE(ABORT,'invalid budget scope');
END;

CREATE TRIGGER finance_division_scope_insert
BEFORE INSERT ON finance_entries
WHEN NEW.division_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM access_divisions WHERE workspace_id=NEW.workspace_id AND event_id=NEW.event_id AND id=NEW.division_id
)
BEGIN
  SELECT RAISE(ABORT,'invalid expense scope');
END;

CREATE TABLE finance_budget_exports (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  event_id TEXT,
  program_id TEXT,
  division_id TEXT,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  row_count INTEGER NOT NULL CHECK (row_count BETWEEN 0 AND 1000),
  occurred_at INTEGER NOT NULL,
  FOREIGN KEY(workspace_id,event_id) REFERENCES pora_events(workspace_id,id),
  FOREIGN KEY(workspace_id,program_id) REFERENCES pora_programs(workspace_id,id),
  FOREIGN KEY(workspace_id,event_id,division_id) REFERENCES access_divisions(workspace_id,event_id,id)
) STRICT;
