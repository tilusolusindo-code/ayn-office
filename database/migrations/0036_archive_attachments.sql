CREATE TABLE archive_attachments (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  target_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('document','report')),
  id TEXT NOT NULL,
  document_id TEXT,
  event_id TEXT,
  version INTEGER NOT NULL CHECK (version>0),
  uploader_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  name TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK (content_type IN ('application/pdf','image/png','image/jpeg','text/plain')),
  byte_count INTEGER NOT NULL CHECK (byte_count BETWEEN 1 AND 5242880),
  digest TEXT NOT NULL CHECK (length(digest)=64),
  storage_key TEXT NOT NULL UNIQUE,
  uploaded_at INTEGER NOT NULL,
  PRIMARY KEY(workspace_id,kind,target_id,id),
  FOREIGN KEY(workspace_id,document_id,version) REFERENCES secretariat_document_versions(workspace_id,id,version),
  FOREIGN KEY(workspace_id,event_id,version) REFERENCES pora_event_report_audit(workspace_id,event_id,version),
  CHECK (
    (kind='document' AND document_id IS NOT NULL AND document_id=target_id AND event_id IS NULL)
    OR (kind='report' AND event_id IS NOT NULL AND event_id=target_id AND document_id IS NULL)
  )
) STRICT;

CREATE INDEX archive_attachments_by_version ON archive_attachments(workspace_id,kind,target_id,version,uploaded_at,id);

CREATE TABLE archive_attachment_reads (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  attachment_id TEXT NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  read_at INTEGER NOT NULL,
  FOREIGN KEY(workspace_id,kind,target_id,attachment_id) REFERENCES archive_attachments(workspace_id,kind,target_id,id)
) STRICT;
