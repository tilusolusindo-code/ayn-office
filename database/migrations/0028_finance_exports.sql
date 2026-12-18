CREATE INDEX finance_export_by_date ON finance_entries(workspace_id,event_id,occurred_on,id)
WHERE status IN ('approved','reconciled');

CREATE TABLE finance_export_audit (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  event_id TEXT,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  row_count INTEGER NOT NULL CHECK (row_count BETWEEN 0 AND 1000),
  occurred_at INTEGER NOT NULL,
  FOREIGN KEY (workspace_id,event_id) REFERENCES pora_events(workspace_id,id)
) STRICT;

CREATE INDEX finance_export_audit_by_workspace ON finance_export_audit(workspace_id,occurred_at,id);
