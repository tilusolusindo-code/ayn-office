BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE TABLE archive_attachments (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  target_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('document','report')),
  id TEXT NOT NULL,
  document_id TEXT,
  event_id TEXT,
  version BIGINT NOT NULL CHECK (version BETWEEN 1 AND 9007199254740991),
  uploader_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  content_type TEXT NOT NULL CHECK (content_type IN ('application/pdf','image/png','image/jpeg','text/plain')),
  byte_count INTEGER NOT NULL CHECK (byte_count BETWEEN 1 AND 5242880),
  digest TEXT NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  storage_key TEXT NOT NULL UNIQUE CHECK (storage_key ~ '^archive/[0-9a-f-]{36}$'),
  uploaded_at BIGINT NOT NULL DEFAULT epoch_seconds(),
  PRIMARY KEY(workspace_id,kind,target_id,id),
  FOREIGN KEY(workspace_id,document_id,version) REFERENCES secretariat_document_versions(workspace_id,id,version),
  FOREIGN KEY(workspace_id,event_id,version) REFERENCES pora_event_report_audit(workspace_id,event_id,version),
  CHECK ((kind='document' AND document_id IS NOT NULL AND document_id=target_id AND event_id IS NULL)
    OR (kind='report' AND event_id IS NOT NULL AND event_id=target_id AND document_id IS NULL))
);
CREATE INDEX archive_attachments_by_version ON archive_attachments(workspace_id,kind,target_id,version,uploaded_at,id);

CREATE TABLE archive_attachment_reads (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  attachment_id TEXT NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  read_at BIGINT NOT NULL DEFAULT epoch_seconds(),
  FOREIGN KEY(workspace_id,kind,target_id,attachment_id) REFERENCES archive_attachments(workspace_id,kind,target_id,id)
);

CREATE FUNCTION staging_archive_target(target_workspace text,target_kind text,target_parent text,target_version bigint)
RETURNS TABLE(actor_id text,version bigint,can_upload boolean)
LANGUAGE sql STABLE SET search_path=pg_catalog,ayn_office AS $$
  SELECT a.id,d.version,
    d.status='draft' AND NOT EXISTS (SELECT 1 FROM secretariat_document_versions later
      WHERE later.workspace_id=d.workspace_id AND later.id=d.id AND later.version>d.version)
  FROM staging_actor() a JOIN secretariat_document_versions d ON d.workspace_id=a.workspace_id
  WHERE target_kind='document' AND a.workspace_id=target_workspace AND a.role IN ('owner','assistant')
    AND a.event_id IS NULL AND a.division_id IS NULL AND d.id=target_parent AND d.version=target_version
    AND d.kind='document' AND (a.role='owner' OR d.confidentiality='office')
  UNION ALL
  SELECT a.id,r.version::bigint,r.status='draft' AND a.role='assistant' AND a.subject=author.subject
  FROM staging_actor() a JOIN pora_event_reports r ON r.workspace_id=a.workspace_id
  JOIN mandates author ON author.id=r.author_mandate_id
  JOIN pora_events e ON e.workspace_id=r.workspace_id AND e.id=r.event_id
  WHERE target_kind='report' AND a.workspace_id=target_workspace AND a.role IN ('owner','assistant')
    AND a.event_id IS NULL AND a.division_id IS NULL AND r.event_id=target_parent AND e.status='completed'
    AND (target_version IS NULL OR r.version=target_version)
$$;
REVOKE ALL ON FUNCTION staging_archive_target(text,text,text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staging_archive_target(text,text,text,bigint) TO ayn_staging_iam_agenda;

ALTER TABLE archive_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE archive_attachment_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON archive_attachments,archive_attachment_reads FROM PUBLIC;
GRANT SELECT,INSERT (workspace_id,target_id,kind,id,document_id,event_id,version,uploader_mandate_id,name,content_type,byte_count,digest,storage_key)
  ON archive_attachments TO ayn_staging_iam_agenda;
GRANT INSERT (id,workspace_id,kind,target_id,attachment_id,actor_mandate_id)
  ON archive_attachment_reads TO ayn_staging_iam_agenda;

CREATE POLICY archive_attachment_read ON archive_attachments FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM staging_archive_target(workspace_id,kind,target_id,CASE WHEN kind='document' THEN version END)));
CREATE POLICY archive_attachment_create ON archive_attachments FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (EXISTS(SELECT 1 FROM staging_archive_target(workspace_id,kind,target_id,version) t
    WHERE t.can_upload AND t.actor_id=uploader_mandate_id));
CREATE POLICY archive_attachment_read_audit ON archive_attachment_reads FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (EXISTS(SELECT 1 FROM staging_actor() a JOIN archive_attachments f ON f.workspace_id=a.workspace_id
    WHERE a.id=archive_attachment_reads.actor_mandate_id AND f.workspace_id=archive_attachment_reads.workspace_id
      AND f.kind=archive_attachment_reads.kind AND f.target_id=archive_attachment_reads.target_id
      AND f.id=archive_attachment_reads.attachment_id));

COMMIT;
