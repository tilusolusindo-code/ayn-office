CREATE TABLE pora_report_exports (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  report_version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  includes_finance INTEGER NOT NULL CHECK (includes_finance IN (0,1)),
  created_at INTEGER NOT NULL,
  FOREIGN KEY(workspace_id,event_id) REFERENCES pora_event_reports(workspace_id,event_id)
) STRICT;

CREATE INDEX pora_report_exports_history ON pora_report_exports(workspace_id,event_id,created_at);
