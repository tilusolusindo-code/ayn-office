BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE TABLE secretariat_document_versions (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  version BIGINT NOT NULL CHECK (version BETWEEN 1 AND 9007199254740991),
  kind TEXT NOT NULL CHECK (kind IN ('document','template')),
  category TEXT NOT NULL CHECK (category IN ('general','assignment_letter','committee_decree','proposal','minutes','receipt','budget','event_report','certificate')),
  confidentiality TEXT NOT NULL CHECK (confidentiality IN ('office','confidential')),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 5000),
  status TEXT NOT NULL CHECK (status IN ('draft','final')),
  source_template_id TEXT,
  source_template_version BIGINT,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  created_at BIGINT NOT NULL DEFAULT epoch_seconds(),
  PRIMARY KEY(workspace_id,id,version),
  FOREIGN KEY(workspace_id,source_template_id,source_template_version)
    REFERENCES secretariat_document_versions(workspace_id,id,version),
  CHECK ((source_template_id IS NULL) = (source_template_version IS NULL)),
  CHECK (kind='document' OR (status='draft' AND source_template_id IS NULL))
);
CREATE INDEX secretariat_documents_by_kind ON secretariat_document_versions(workspace_id,kind,id) WHERE version=1;

CREATE TABLE secretariat_document_exports (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  version BIGINT NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  occurred_at BIGINT NOT NULL DEFAULT epoch_seconds(),
  FOREIGN KEY(workspace_id,document_id,version) REFERENCES secretariat_document_versions(workspace_id,id,version)
);
CREATE INDEX secretariat_document_exports_history ON secretariat_document_exports(workspace_id,document_id,occurred_at);

ALTER TABLE secretariat_document_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE secretariat_document_exports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON secretariat_document_versions,secretariat_document_exports FROM PUBLIC;
GRANT SELECT,INSERT (workspace_id,id,version,kind,category,confidentiality,title,content,status,
  source_template_id,source_template_version,actor_mandate_id) ON secretariat_document_versions TO ayn_staging_iam_agenda;
GRANT INSERT (id,workspace_id,document_id,version,actor_mandate_id) ON secretariat_document_exports TO ayn_staging_iam_agenda;

CREATE POLICY secretariat_document_read ON secretariat_document_versions FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM staging_actor() a WHERE a.workspace_id=secretariat_document_versions.workspace_id
    AND a.event_id IS NULL AND a.division_id IS NULL AND (a.role='owner' OR (a.role='assistant' AND confidentiality='office'))));

CREATE POLICY secretariat_document_append ON secretariat_document_versions FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (EXISTS(SELECT 1 FROM staging_actor() a WHERE a.workspace_id=secretariat_document_versions.workspace_id
    AND a.event_id IS NULL AND a.division_id IS NULL AND a.id=actor_mandate_id
    AND (a.role='owner' OR (a.role='assistant' AND confidentiality='office' AND status='draft'))));

CREATE POLICY secretariat_document_export ON secretariat_document_exports FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (EXISTS(SELECT 1 FROM staging_actor() a
    JOIN secretariat_document_versions d ON d.workspace_id=a.workspace_id
      AND d.id=secretariat_document_exports.document_id AND d.version=secretariat_document_exports.version
    WHERE a.workspace_id=secretariat_document_exports.workspace_id AND a.id=secretariat_document_exports.actor_mandate_id
      AND a.event_id IS NULL AND a.division_id IS NULL AND d.kind='document' AND d.status='final'
      AND (a.role='owner' OR (a.role='assistant' AND d.confidentiality='office'))));

CREATE FUNCTION validate_secretariat_document_version() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,ayn_office AS $$
DECLARE previous secretariat_document_versions%ROWTYPE;
BEGIN
  IF NEW.version=1 THEN
    IF NEW.status<>'draft' OR (NEW.source_template_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM secretariat_document_versions d WHERE d.workspace_id=NEW.workspace_id
        AND d.kind='template' AND d.id=NEW.source_template_id AND d.version=NEW.source_template_version
        AND (d.confidentiality='office' OR NEW.confidentiality='confidential') AND d.title=NEW.title AND d.content=NEW.content
    )) THEN
      RAISE EXCEPTION 'invalid first document version' USING ERRCODE='23514';
    END IF;
  ELSE
    SELECT * INTO previous FROM secretariat_document_versions d
      WHERE d.workspace_id=NEW.workspace_id AND d.id=NEW.id AND d.version=NEW.version-1;
    IF NOT FOUND OR previous.status<>'draft' OR ROW(previous.kind,previous.category,previous.confidentiality,
        previous.source_template_id,previous.source_template_version)
      IS DISTINCT FROM ROW(NEW.kind,NEW.category,NEW.confidentiality,NEW.source_template_id,NEW.source_template_version)
      OR (NEW.status='final' AND (previous.kind<>'document' OR ROW(previous.title,previous.content) IS DISTINCT FROM ROW(NEW.title,NEW.content))) THEN
      RAISE EXCEPTION 'invalid next document version' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION validate_secretariat_document_version() FROM PUBLIC;
CREATE TRIGGER secretariat_document_validate BEFORE INSERT ON secretariat_document_versions
  FOR EACH ROW EXECUTE FUNCTION validate_secretariat_document_version();

COMMIT;
