-- PROPOSAL ONLY — NOT A NUMBERED MIGRATION.
-- This file is intentionally outside the migration runner.
-- Do not execute until the Product Owner approves Migration A and the
-- staging backup/rollback + test plan is accepted.
BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE TABLE gis_datasets (
  workspace_id text NOT NULL REFERENCES workspaces(id),
  dataset_id uuid NOT NULL,
  dataset_kind text NOT NULL CHECK(dataset_kind IN ('administrative_boundary','electoral_district_boundary')),
  publisher text NOT NULL CHECK(publisher IN ('BIG','KPU','other_reviewed')),
  jurisdiction_code text NOT NULL CHECK(jurisdiction_code='ID-JK'),
  title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 180),
  source_url text NOT NULL CHECK(source_url ~ '^https://'),
  license_ref text,
  attribution_text text,
  created_by_mandate_id text NOT NULL REFERENCES mandates(id),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  archived_at timestamptz,
  PRIMARY KEY(workspace_id,dataset_id),
  CHECK((dataset_kind='administrative_boundary' AND publisher='BIG')
     OR (dataset_kind='electoral_district_boundary' AND publisher='KPU'))
);

CREATE TABLE gis_dataset_versions (
  workspace_id text NOT NULL,
  dataset_id uuid NOT NULL,
  version_id uuid NOT NULL,
  source_release text NOT NULL CHECK(length(btrim(source_release)) BETWEEN 1 AND 120),
  source_published_at date,
  valid_from date NOT NULL,
  valid_until date,
  crs text NOT NULL CHECK(length(btrim(crs)) BETWEEN 1 AND 80),
  geometry_format text NOT NULL CHECK(geometry_format IN ('GeoJSON','GPKG','Shapefile','other_reviewed')),
  feature_count integer CHECK(feature_count IS NULL OR feature_count>=0),
  artifact_sha256 text CHECK(artifact_sha256 IS NULL OR artifact_sha256 ~ '^[0-9a-f]{64}$'),
  normalized_sha256 text CHECK(normalized_sha256 IS NULL OR normalized_sha256 ~ '^[0-9a-f]{64}$'),
  license_evidence_ref text,
  attribution_evidence_ref text,
  election_year integer,
  electoral_level text CHECK(electoral_level IS NULL OR electoral_level IN ('DPRD_PROVINSI','DPRD_KAB_KOTA','DPR_RI')),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','review_required','approved_for_uat','archived')),
  created_by_mandate_id text NOT NULL REFERENCES mandates(id),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY(workspace_id,dataset_id,version_id),
  FOREIGN KEY(workspace_id,dataset_id) REFERENCES gis_datasets(workspace_id,dataset_id),
  CHECK(valid_until IS NULL OR valid_until>valid_from),
  CHECK((election_year IS NULL AND electoral_level IS NULL)
     OR (election_year BETWEEN 1950 AND 2100 AND electoral_level IS NOT NULL))
);

CREATE TABLE gis_dataset_decisions (
  workspace_id text NOT NULL,
  dataset_id uuid NOT NULL,
  version_id uuid NOT NULL,
  decision_id uuid NOT NULL,
  action text NOT NULL CHECK(action IN ('submitted','returned','approved_for_uat','rejected','archived')),
  actor_mandate_id text NOT NULL REFERENCES mandates(id),
  actor_subject text NOT NULL REFERENCES identities(subject),
  reason_code text NOT NULL CHECK(length(btrim(reason_code)) BETWEEN 1 AND 80),
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(evidence_refs)='array'),
  occurred_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY(workspace_id,decision_id),
  FOREIGN KEY(workspace_id,dataset_id,version_id)
    REFERENCES gis_dataset_versions(workspace_id,dataset_id,version_id)
);

CREATE TABLE gis_mandate_dataset_scopes (
  workspace_id text NOT NULL REFERENCES workspaces(id),
  mandate_id text NOT NULL REFERENCES mandates(id),
  dataset_id uuid NOT NULL,
  version_id uuid NOT NULL,
  scope_kind text NOT NULL CHECK(scope_kind IN ('all_features','feature_allowlist')),
  feature_codes text[] NOT NULL DEFAULT '{}',
  granted_by_mandate_id text NOT NULL REFERENCES mandates(id),
  granted_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  revoked_at timestamptz,
  PRIMARY KEY(workspace_id,mandate_id,dataset_id,version_id),
  FOREIGN KEY(workspace_id,dataset_id,version_id)
    REFERENCES gis_dataset_versions(workspace_id,dataset_id,version_id),
  CHECK((scope_kind='all_features' AND cardinality(feature_codes)=0)
     OR (scope_kind='feature_allowlist' AND cardinality(feature_codes)>0)),
  CHECK(revoked_at IS NULL OR revoked_at>=granted_at)
);

ALTER TABLE gis_datasets ENABLE ROW LEVEL SECURITY;
ALTER TABLE gis_dataset_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE gis_dataset_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE gis_mandate_dataset_scopes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON gis_datasets, gis_dataset_versions, gis_dataset_decisions, gis_mandate_dataset_scopes FROM PUBLIC;

-- Initial read policy only. Mutation grants and command functions are a separate
-- reviewed API task; no client role gets direct write access in this proposal.
GRANT SELECT ON gis_datasets, gis_dataset_versions, gis_dataset_decisions, gis_mandate_dataset_scopes
  TO ayn_staging_iam_agenda;

CREATE POLICY gis_dataset_read ON gis_datasets FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM staging_actor() a WHERE a.workspace_id=gis_datasets.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL));

CREATE POLICY gis_dataset_version_read ON gis_dataset_versions FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM staging_actor() a WHERE a.workspace_id=gis_dataset_versions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL));

CREATE POLICY gis_dataset_decision_read ON gis_dataset_decisions FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM staging_actor() a WHERE a.workspace_id=gis_dataset_decisions.workspace_id
    AND a.id=gis_dataset_decisions.actor_mandate_id AND a.role IN ('owner','assistant')
    AND a.event_id IS NULL AND a.division_id IS NULL));

CREATE POLICY gis_mandate_dataset_scope_read ON gis_mandate_dataset_scopes FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM staging_actor() a WHERE a.workspace_id=gis_mandate_dataset_scopes.workspace_id
    AND a.id=gis_mandate_dataset_scopes.mandate_id AND a.role IN ('owner','assistant')
    AND a.event_id IS NULL AND a.division_id IS NULL));

COMMIT;
