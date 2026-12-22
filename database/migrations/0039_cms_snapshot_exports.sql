CREATE TABLE cms_snapshot_exports (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  export_id TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  occurred_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id,export_id),
  FOREIGN KEY (workspace_id,draft_id,version) REFERENCES cms_draft_revisions(workspace_id,id,version)
) STRICT;
