BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE TABLE cms_draft_revisions (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  version BIGINT NOT NULL CHECK (version BETWEEN 1 AND 9007199254740991),
  slug TEXT NOT NULL CHECK (length(slug) BETWEEN 2 AND 80 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 4000),
  status TEXT NOT NULL CHECK (status IN ('draft','in_review','changes_requested','approved')),
  reason TEXT CHECK (reason IS NULL OR length(reason) BETWEEN 1 AND 500),
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  created_at BIGINT NOT NULL DEFAULT epoch_seconds(),
  PRIMARY KEY (workspace_id,id,version),
  CHECK ((status='changes_requested')=(reason IS NOT NULL)),
  CHECK (version>1 OR status='draft')
);
CREATE UNIQUE INDEX cms_workspace_slug ON cms_draft_revisions(workspace_id,slug) WHERE version=1;

CREATE TABLE cms_snapshot_exports (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  export_id TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  version BIGINT NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  occurred_at BIGINT NOT NULL DEFAULT epoch_seconds(),
  PRIMARY KEY (workspace_id,export_id),
  FOREIGN KEY (workspace_id,draft_id,version) REFERENCES cms_draft_revisions(workspace_id,id,version)
);
ALTER TABLE cms_draft_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms_snapshot_exports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cms_draft_revisions,cms_snapshot_exports FROM PUBLIC;
GRANT SELECT,INSERT(workspace_id,id,version,slug,title,content,status,reason,actor_mandate_id)
  ON cms_draft_revisions TO ayn_staging_iam_agenda;
GRANT INSERT(workspace_id,export_id,draft_id,version,actor_mandate_id)
  ON cms_snapshot_exports TO ayn_staging_iam_agenda;

CREATE POLICY cms_revision_read ON cms_draft_revisions FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM staging_actor() a WHERE a.workspace_id=cms_draft_revisions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL));
CREATE POLICY cms_revision_append ON cms_draft_revisions FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (EXISTS(SELECT 1 FROM staging_actor() a WHERE a.workspace_id=cms_draft_revisions.workspace_id
    AND a.id=actor_mandate_id AND a.event_id IS NULL AND a.division_id IS NULL
    AND ((a.role='assistant' AND status IN ('draft','in_review'))
      OR (a.role='owner' AND version>1 AND status IN ('draft','in_review','changes_requested','approved')))));
CREATE POLICY cms_snapshot_record ON cms_snapshot_exports FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (EXISTS(SELECT 1 FROM staging_actor() a JOIN cms_draft_revisions r ON r.workspace_id=a.workspace_id
    WHERE a.workspace_id=cms_snapshot_exports.workspace_id AND a.id=cms_snapshot_exports.actor_mandate_id
      AND a.role='owner' AND a.event_id IS NULL AND a.division_id IS NULL AND r.id=draft_id
      AND r.version=cms_snapshot_exports.version AND r.status='approved'));

CREATE FUNCTION validate_cms_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,ayn_office AS $$
DECLARE previous cms_draft_revisions%ROWTYPE;
DECLARE author_subject text;
DECLARE actor_subject text;
DECLARE actor_role text;
BEGIN
  IF NEW.version=1 THEN RETURN NEW; END IF;

  SELECT * INTO previous FROM cms_draft_revisions d
    WHERE d.workspace_id=NEW.workspace_id AND d.id=NEW.id AND d.version=NEW.version-1;
  SELECT m.subject INTO author_subject FROM cms_draft_revisions d JOIN mandates m ON m.id=d.actor_mandate_id
    WHERE d.workspace_id=NEW.workspace_id AND d.id=NEW.id AND d.version=1;
  SELECT a.subject,a.role INTO actor_subject,actor_role FROM staging_actor() a
    WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.actor_mandate_id AND a.event_id IS NULL AND a.division_id IS NULL;

  IF previous.version IS NULL OR author_subject IS NULL OR actor_subject IS NULL OR previous.slug<>NEW.slug OR NOT (
    (actor_subject=author_subject AND NEW.status='draft' AND previous.status IN ('draft','changes_requested')) OR
    (actor_subject=author_subject AND NEW.status='in_review' AND previous.status='draft'
      AND ROW(previous.title,previous.content) = ROW(NEW.title,NEW.content)) OR
    (actor_role='owner' AND actor_subject<>author_subject AND NEW.status IN ('approved','changes_requested') AND previous.status='in_review'
      AND ROW(previous.title,previous.content) = ROW(NEW.title,NEW.content))
  ) THEN
    RAISE EXCEPTION 'invalid editorial transition' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION validate_cms_revision() FROM PUBLIC;
CREATE TRIGGER validate_cms_revision BEFORE INSERT ON cms_draft_revisions FOR EACH ROW EXECUTE FUNCTION validate_cms_revision();

COMMIT;
