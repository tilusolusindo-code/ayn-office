CREATE TABLE secretariat_document_exports (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  occurred_at INTEGER NOT NULL,
  FOREIGN KEY(workspace_id,document_id,version) REFERENCES secretariat_document_versions(workspace_id,id,version)
) STRICT;

CREATE INDEX secretariat_document_exports_history ON secretariat_document_exports(workspace_id,document_id,occurred_at);
