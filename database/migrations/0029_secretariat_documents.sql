CREATE TABLE secretariat_document_versions (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  kind TEXT NOT NULL CHECK (kind IN ('document','template')),
  category TEXT NOT NULL CHECK (category IN ('general','assignment_letter','committee_decree','proposal','minutes','receipt','budget','event_report','certificate')),
  confidentiality TEXT NOT NULL CHECK (confidentiality IN ('office','confidential')),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','final')),
  source_template_id TEXT,
  source_template_version INTEGER,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(workspace_id,id,version),
  FOREIGN KEY(workspace_id,source_template_id,source_template_version)
    REFERENCES secretariat_document_versions(workspace_id,id,version),
  CHECK ((source_template_id IS NULL) = (source_template_version IS NULL)),
  CHECK (kind = 'document' OR (status = 'draft' AND source_template_id IS NULL))
) STRICT;

CREATE INDEX secretariat_documents_by_kind ON secretariat_document_versions(workspace_id,kind,id)
WHERE version = 1;
