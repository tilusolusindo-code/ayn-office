-- PROPOSAL ONLY — immutable registered GIS geometry payload storage.
-- Depends on gis_registry_v3_schema.sql. Not a numbered migration.
-- No PostGIS extension, external data import, staging/production mutation, or API release.
BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

CREATE TABLE gis_dataset_geometry_payloads (
  workspace_id text NOT NULL,
  dataset_id uuid NOT NULL,
  version_id uuid NOT NULL,
  payload_id uuid NOT NULL,
  payload_format text NOT NULL CHECK (payload_format='GeoJSON'),
  payload jsonb NOT NULL CHECK (
    jsonb_typeof(payload)='object'
    AND payload->>'type'='FeatureCollection'
    AND jsonb_typeof(payload->'features')='array'
  ),
  feature_count integer NOT NULL CHECK (feature_count BETWEEN 0 AND 500),
  vertex_count integer NOT NULL CHECK (vertex_count BETWEEN 0 AND 20000),
  canonical_sha256 text NOT NULL CHECK (canonical_sha256 ~ '^[0-9a-f]{64}$'),
  canonical_bytes integer NOT NULL CHECK (canonical_bytes BETWEEN 1 AND 5242880),
  validator_version text NOT NULL CHECK (length(btrim(validator_version)) BETWEEN 1 AND 80),
  stored_by_mandate_id text NOT NULL REFERENCES mandates(id),
  stored_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (workspace_id,dataset_id,version_id,payload_id),
  UNIQUE (workspace_id,dataset_id,version_id),
  FOREIGN KEY (workspace_id,dataset_id,version_id)
    REFERENCES gis_dataset_versions(workspace_id,dataset_id,version_id)
);

-- Payloads are immutable and version-bound. A replacement is a new dataset version,
-- never an UPDATE to an existing payload.
CREATE FUNCTION gis_reject_geometry_payload_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path=pg_catalog,ayn_office
AS $$
BEGIN
  RAISE EXCEPTION 'GIS geometry payload is immutable' USING ERRCODE='55000';
END;
$$;
CREATE TRIGGER gis_geometry_payload_immutable
BEFORE UPDATE OR DELETE ON gis_dataset_geometry_payloads
FOR EACH ROW EXECUTE FUNCTION gis_reject_geometry_payload_mutation();

ALTER TABLE gis_dataset_geometry_payloads ENABLE ROW LEVEL SECURITY;
ALTER TABLE gis_dataset_geometry_payloads FORCE ROW LEVEL SECURITY;

-- Deliberately no application SELECT/INSERT/UPDATE/DELETE grants and no RLS policy.
-- A future ingestion/read function must validate the canonical checksum, run the
-- dependency-free geometry validator, and call gis_can_read_dataset_version in
-- the same transaction before any payload bytes are returned.

REVOKE ALL ON gis_dataset_geometry_payloads FROM PUBLIC, ayn_staging_iam_agenda;
REVOKE ALL ON FUNCTION gis_reject_geometry_payload_mutation() FROM PUBLIC, ayn_staging_iam_agenda;

COMMIT;
