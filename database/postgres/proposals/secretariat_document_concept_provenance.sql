-- PROPOSAL ONLY: do not add to automated migrations or mount a runtime route.
-- This proves exact, version-keyed visibility of approved metadata against the
-- native document ACL. It does not define the workspace taxonomy or reviewer UX.
-- An authorized editor must approve the catalogue, review workflow, and
-- grant/revocation policy before any operational activation or data backfill.
BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE TABLE secretariat_concept_terms (
  workspace_id text NOT NULL REFERENCES workspaces(id),
  taxonomy_version text NOT NULL CHECK (taxonomy_version ~ '^[a-z0-9_-]{1,64}$'),
  concept_id text NOT NULL CHECK (concept_id ~ '^[a-z0-9_-]{1,64}$'),
  source_revision text NOT NULL CHECK (source_revision ~ '^[a-zA-Z0-9._-]{1,128}$'),
  reviewer_mandate_id text NOT NULL REFERENCES mandates(id),
  reviewed_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY(workspace_id,taxonomy_version,concept_id)
);
CREATE TABLE secretariat_concept_labels (
  workspace_id text NOT NULL,
  document_id text NOT NULL,
  document_version bigint NOT NULL,
  taxonomy_version text NOT NULL,
  concept_id text NOT NULL,
  reviewed_evidence_ref text NOT NULL CHECK (reviewed_evidence_ref ~ '^[a-zA-Z0-9._-]{1,128}$'),
  reviewer_mandate_id text NOT NULL REFERENCES mandates(id),
  reviewed_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY(workspace_id,document_id,document_version,taxonomy_version,concept_id),
  FOREIGN KEY(workspace_id,document_id,document_version) REFERENCES secretariat_document_versions(workspace_id,id,version),
  FOREIGN KEY(workspace_id,taxonomy_version,concept_id) REFERENCES secretariat_concept_terms(workspace_id,taxonomy_version,concept_id)
);
CREATE TABLE secretariat_concept_document_grants (
  workspace_id text NOT NULL,
  document_id text NOT NULL,
  document_version bigint NOT NULL,
  mandate_id text NOT NULL REFERENCES mandates(id),
  granted_by_mandate_id text NOT NULL REFERENCES mandates(id),
  granted_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  revoked_at timestamptz,
  PRIMARY KEY(workspace_id,document_id,document_version,mandate_id),
  FOREIGN KEY(workspace_id,document_id,document_version) REFERENCES secretariat_document_versions(workspace_id,id,version),
  CHECK(revoked_at IS NULL OR revoked_at>=granted_at)
);
CREATE INDEX secretariat_concept_grants_by_mandate ON secretariat_concept_document_grants(mandate_id,workspace_id,document_id,document_version)
  WHERE revoked_at IS NULL;

CREATE FUNCTION validate_secretariat_concept_review() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,ayn_office AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM active_mandates m WHERE m.id=NEW.reviewer_mandate_id
    AND m.workspace_id=NEW.workspace_id AND m.role='owner' AND m.event_id IS NULL AND m.division_id IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Concept review must reference an active owner in the same workspace';
  END IF;
  RETURN NEW;
END;
$$;
CREATE FUNCTION validate_secretariat_concept_grant() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,ayn_office AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM active_mandates m WHERE m.id=NEW.granted_by_mandate_id AND m.workspace_id=NEW.workspace_id
    AND m.role='owner' AND m.event_id IS NULL AND m.division_id IS NULL)
    OR NOT EXISTS(SELECT 1 FROM active_mandates m WHERE m.id=NEW.mandate_id AND m.workspace_id=NEW.workspace_id
    AND m.role IN ('owner','assistant') AND m.event_id IS NULL AND m.division_id IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Concept grant must use active workspace mandates';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER concept_terms_provenance BEFORE INSERT ON secretariat_concept_terms
  FOR EACH ROW EXECUTE FUNCTION validate_secretariat_concept_review();
CREATE TRIGGER concept_labels_provenance BEFORE INSERT ON secretariat_concept_labels
  FOR EACH ROW EXECUTE FUNCTION validate_secretariat_concept_review();
CREATE TRIGGER concept_grants_provenance BEFORE INSERT ON secretariat_concept_document_grants
  FOR EACH ROW EXECUTE FUNCTION validate_secretariat_concept_grant();
REVOKE ALL ON FUNCTION validate_secretariat_concept_review(),validate_secretariat_concept_grant() FROM PUBLIC;

ALTER TABLE secretariat_concept_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE secretariat_concept_labels ENABLE ROW LEVEL SECURITY;
ALTER TABLE secretariat_concept_document_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON secretariat_concept_terms,secretariat_concept_labels,secretariat_concept_document_grants FROM PUBLIC;

-- App access is read-only and metadata-projected. No taxonomy editing, publishing,
-- scanner/content access, or means of issuing a concept grant is added here.
GRANT SELECT(workspace_id,document_id,document_version,mandate_id)
  ON secretariat_concept_document_grants TO ayn_staging_iam_agenda;
GRANT SELECT(workspace_id,document_id,document_version,taxonomy_version,concept_id)
  ON secretariat_concept_labels TO ayn_staging_iam_agenda;
CREATE POLICY secretariat_concept_grant_read ON secretariat_concept_document_grants FOR SELECT TO ayn_staging_iam_agenda
  USING (revoked_at IS NULL AND EXISTS (
    SELECT 1 FROM staging_actor() a
    JOIN secretariat_document_versions d ON d.workspace_id=a.workspace_id
      AND d.workspace_id=secretariat_concept_document_grants.workspace_id
      AND d.id=secretariat_concept_document_grants.document_id AND d.version=secretariat_concept_document_grants.document_version
    WHERE a.id=secretariat_concept_document_grants.mandate_id AND a.event_id IS NULL AND a.division_id IS NULL
      AND a.role IN ('owner','assistant') AND d.kind='document'
      AND NOT EXISTS(SELECT 1 FROM secretariat_document_versions newer
        WHERE newer.workspace_id=d.workspace_id AND newer.id=d.id AND newer.version>d.version)
  ));
CREATE POLICY secretariat_concept_label_read ON secretariat_concept_labels FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS (
    SELECT 1 FROM secretariat_concept_document_grants g
    WHERE g.workspace_id=secretariat_concept_labels.workspace_id AND g.document_id=secretariat_concept_labels.document_id
      AND g.document_version=secretariat_concept_labels.document_version
  ));
-- Reviewed taxonomy facets bind to the exact document version; the native
-- category and classification remain authoritative in secretariat_document_versions.
CREATE TABLE secretariat_concept_facets (
  workspace_id text NOT NULL,
  document_id text NOT NULL,
  document_version bigint NOT NULL,
  taxonomy_version text NOT NULL CHECK(taxonomy_version='governed-taxonomy-v1'),
  module text NOT NULL CHECK(module IN ('secretariat','finance','pora')),
  division text NOT NULL CHECK(division IN ('secretariat','finance','pora')),
  reviewed_evidence_ref text NOT NULL CHECK (reviewed_evidence_ref ~ '^[a-zA-Z0-9._-]{1,128}$'),
  reviewer_mandate_id text NOT NULL REFERENCES mandates(id),
  reviewed_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY(workspace_id,document_id,document_version,taxonomy_version),
  FOREIGN KEY(workspace_id,document_id,document_version) REFERENCES secretariat_document_versions(workspace_id,id,version)
);
CREATE TRIGGER concept_facets_provenance BEFORE INSERT ON secretariat_concept_facets
  FOR EACH ROW EXECUTE FUNCTION validate_secretariat_concept_review();
ALTER TABLE secretariat_concept_facets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON secretariat_concept_facets FROM PUBLIC;
GRANT SELECT(workspace_id,document_id,document_version,taxonomy_version,module,division)
  ON secretariat_concept_facets TO ayn_staging_iam_agenda;
CREATE POLICY secretariat_concept_facet_read ON secretariat_concept_facets FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS (
    SELECT 1 FROM secretariat_concept_document_grants g
      WHERE g.workspace_id=secretariat_concept_facets.workspace_id AND g.document_id=secretariat_concept_facets.document_id
        AND g.document_version=secretariat_concept_facets.document_version
  ));
COMMIT;
