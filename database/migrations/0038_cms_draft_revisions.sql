CREATE TABLE cms_draft_revisions (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','in_review','changes_requested','approved')),
  reason TEXT,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id,id,version),
  CHECK ((status = 'changes_requested') = (reason IS NOT NULL)),
  CHECK (version > 1 OR status = 'draft')
) STRICT;

CREATE UNIQUE INDEX cms_workspace_slug ON cms_draft_revisions(workspace_id,slug) WHERE version=1;
