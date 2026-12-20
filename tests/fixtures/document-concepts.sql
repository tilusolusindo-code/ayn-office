-- Synthetic PostgreSQL rehearsal only. Never apply as a cloud migration.
CREATE SCHEMA ayn_concept_fixture;
REVOKE ALL ON SCHEMA ayn_concept_fixture FROM PUBLIC;
CREATE TABLE ayn_concept_fixture.documents (
  workspace_id text NOT NULL REFERENCES ayn_office.workspaces(id),
  id text NOT NULL CHECK (id ~ '^fixture-[a-z0-9-]{1,88}$'),
  version integer NOT NULL CHECK (version > 0),
  PRIMARY KEY (workspace_id, id)
);
CREATE TABLE ayn_concept_fixture.document_mandates (
  workspace_id text NOT NULL,
  document_id text NOT NULL,
  mandate_id text NOT NULL REFERENCES ayn_office.mandates(id),
  PRIMARY KEY (workspace_id, document_id, mandate_id),
  FOREIGN KEY (workspace_id, document_id) REFERENCES ayn_concept_fixture.documents(workspace_id, id)
);
CREATE TABLE ayn_concept_fixture.labels (
  workspace_id text NOT NULL,
  document_id text NOT NULL,
  label_slot integer NOT NULL CHECK (label_slot BETWEEN 1 AND 8),
  document_version integer NOT NULL CHECK (document_version > 0),
  concept_id text NOT NULL CHECK (concept_id ~ '^[a-z][a-z0-9-]{0,63}$'),
  taxonomy_version text NOT NULL CHECK (taxonomy_version ~ '^fixture-taxonomy-v[1-9][0-9]{0,5}$'),
  review text NOT NULL CHECK (review IN ('fixture-reviewed', 'fixture-pending')),
  PRIMARY KEY (workspace_id, document_id, label_slot),
  FOREIGN KEY (workspace_id, document_id) REFERENCES ayn_concept_fixture.documents(workspace_id, id)
);
-- Reviewed, version-bound synthetic tags. They do not grant visibility.
CREATE TABLE ayn_concept_fixture.document_facets (
  workspace_id text NOT NULL,
  document_id text NOT NULL,
  document_version integer NOT NULL CHECK (document_version > 0),
  taxonomy_version text NOT NULL CHECK (taxonomy_version ~ '^fixture-taxonomy-v[1-9][0-9]{0,5}$'),
  review text NOT NULL CHECK (review IN ('fixture-reviewed', 'fixture-pending')),
  module text NOT NULL CHECK (module IN ('secretariat', 'finance', 'pora')),
  division text NOT NULL CHECK (division IN ('fixture-division-secretariat', 'fixture-division-finance', 'fixture-division-pora')),
  document_type text NOT NULL CHECK (document_type IN ('correspondence', 'activity-report', 'transfer-evidence', 'reconciliation')),
  classification text NOT NULL CHECK (classification IN ('office', 'confidential')),
  PRIMARY KEY (workspace_id, document_id, document_version),
  FOREIGN KEY (workspace_id, document_id) REFERENCES ayn_concept_fixture.documents(workspace_id, id)
);
CREATE INDEX fixture_concept_grant_lookup ON ayn_concept_fixture.document_mandates(workspace_id, mandate_id, document_id);
GRANT USAGE ON SCHEMA ayn_concept_fixture TO ayn_staging_iam_agenda;
GRANT SELECT ON ALL TABLES IN SCHEMA ayn_concept_fixture TO ayn_staging_iam_agenda;
