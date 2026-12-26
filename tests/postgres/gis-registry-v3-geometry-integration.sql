-- End-to-end database integration for the synthetic registered geometry path.
-- Invoked only from the disposable PostgreSQL 17.12 concurrency harness.
BEGIN;

DO $privileges$
BEGIN
  IF has_function_privilege('ayn_gis_ingest_definer',
    'ayn_office.gis_decide_dataset_version(text,uuid,uuid,uuid,text,text,jsonb)','EXECUTE')
    OR has_function_privilege('ayn_gis_ingest_definer',
    'ayn_office.gis_grant_dataset_scope(text,uuid,uuid,text,uuid,uuid,text)','EXECUTE')
    OR has_function_privilege('ayn_gis_ingest_definer',
    'ayn_office.gis_revoke_dataset_scope(text,uuid,uuid,uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Ingestion definer must not approve or grant/revoke datasets';
  END IF;
  IF has_table_privilege('ayn_gis_ingest_definer','ayn_office.gis_dataset_decisions','INSERT')
     OR has_table_privilege('ayn_gis_ingest_definer','ayn_office.gis_mandate_dataset_scope_events','INSERT')
     OR has_table_privilege('ayn_gis_ingest_definer','ayn_office.gis_dataset_versions','UPDATE') THEN
    RAISE EXCEPTION 'Ingestion definer has governance mutation privilege';
  END IF;
END;
$privileges$;

-- The database validates the canonical bytes and SHA-256 before actor
-- authorization or insertion; a mismatched digest must be rejected.
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $checksum_mismatch$
DECLARE denied boolean:=false;
BEGIN
  BEGIN
    PERFORM ayn_office.gis_store_geometry_payload(
      'gis-concurrency-workspace',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
      '{"type":"FeatureCollection","features":[{"type":"Feature","id":"a","properties":{},"geometry":{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]]}}]}'::jsonb,
      '{"features":[{"geometry":{"coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]],"type":"Polygon"},"id":"a","properties":{},"type":"Feature"}],"type":"FeatureCollection"}',
      1,5,repeat('0',64),
      octet_length('{"features":[{"geometry":{"coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]],"type":"Polygon"},"id":"a","properties":{},"type":"Feature"}],"type":"FeatureCollection"}'),
      'ayn-geojson-polygon-v1'
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Ingestion accepted a checksum mismatch'; END IF;
END;
$checksum_mismatch$;
RESET ROLE;

-- Ingestion is only eligible while a version is submitted and unresolved.
-- The shared fixture is already approved, so a second ingest must be denied
-- and must not alter the decision ledger or its stored payload.
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $ingest_denial$
DECLARE before_count bigint; after_count bigint; denied boolean:=false;
BEGIN
  SELECT count(*) INTO before_count FROM ayn_office.gis_dataset_decisions
  WHERE workspace_id='gis-concurrency-workspace'
    AND dataset_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1'
    AND version_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2';
  BEGIN
    PERFORM ayn_office.gis_store_geometry_payload(
      'gis-concurrency-workspace',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
      '{"type":"FeatureCollection","features":[{"type":"Feature","id":"a","properties":{},"geometry":{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]]}}]}'::jsonb,
      '{"features":[{"geometry":{"coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]],"type":"Polygon"},"id":"a","properties":{},"type":"Feature"}],"type":"FeatureCollection"}',
      1,5,
      encode(sha256(convert_to('{"features":[{"geometry":{"coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]],"type":"Polygon"},"id":"a","properties":{},"type":"Feature"}],"type":"FeatureCollection"}','UTF8')),'hex'),
      octet_length('{"features":[{"geometry":{"coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]],"type":"Polygon"},"id":"a","properties":{},"type":"Feature"}],"type":"FeatureCollection"}'),
      'ayn-geojson-polygon-v1'
    );
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Ingestion accepted a version after approval'; END IF;
  SELECT count(*) INTO after_count FROM ayn_office.gis_dataset_decisions
  WHERE workspace_id='gis-concurrency-workspace'
    AND dataset_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1'
    AND version_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2';
  IF before_count<>after_count THEN RAISE EXCEPTION 'Ingestion changed approval ledger'; END IF;
END;
$ingest_denial$;
RESET ROLE;

-- The approved grant for target3 is independent of the metadata-denial and
-- read-authorization fixtures. Read the persisted payload under that session.
SELECT set_config('ayn.subject','gis-concurrency-target',true);
SELECT set_config('ayn.session_token',repeat('c',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-target3-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $read_positive$
DECLARE row_data record; actual_hash text;
BEGIN
  SELECT * INTO row_data FROM ayn_office.gis_read_geometry_payload(
    'gis-concurrency-workspace','gis-concurrency-target3-mandate',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2'
  );
  IF row_data.payload IS NULL THEN RAISE EXCEPTION 'Authorized geometry read returned no stored payload'; END IF;
  actual_hash:=encode(sha256(convert_to('{"features":[{"geometry":{"coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]],"type":"Polygon"},"id":"a","properties":{},"type":"Feature"}],"type":"FeatureCollection"}','UTF8')),'hex');
  IF actual_hash<>row_data.canonical_sha256 THEN
    RAISE EXCEPTION 'Persisted canonical SHA-256 does not match actual canonical bytes';
  END IF;
  IF row_data.canonical_bytes<=0 OR length(row_data.canonical_sha256)<>64
     OR row_data.feature_count<>1 OR row_data.vertex_count<>5 THEN
    RAISE EXCEPTION 'Persisted geometry metadata does not match fixture';
  END IF;
END;
$read_positive$;

RESET ROLE;
DO $audit_assert$
BEGIN
  IF (SELECT count(*) FROM ayn_office.gis_geometry_access_audit
      WHERE workspace_id='gis-concurrency-workspace'
        AND selected_mandate_id='gis-concurrency-target3-mandate'
        AND dataset_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1'
        AND version_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2'
        AND outcome='served')<>1 THEN
    RAISE EXCEPTION 'Successful geometry read was not audited';
  END IF;
END;
$audit_assert$;
SET LOCAL ROLE ayn_staging_iam_agenda;
-- RLS and the immutable trigger prevent the app role from changing stored bytes.
DO $immutable$
DECLARE denied boolean:=false;
BEGIN
  BEGIN
    UPDATE ayn_office.gis_dataset_geometry_payloads SET canonical_sha256=repeat('0',64)
    WHERE workspace_id='gis-concurrency-workspace'
      AND dataset_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1'
      AND version_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2';
  EXCEPTION WHEN insufficient_privilege OR SQLSTATE '55000' THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Application role changed immutable geometry payload'; END IF;
END;
$immutable$;
RESET ROLE;

-- Revoke the target3 grant and prove that the next database read yields no row.
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT result FROM ayn_office.gis_revoke_dataset_scope(
  'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea7',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea8',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea5','geometry_integration_revoke'
);
RESET ROLE;
SELECT set_config('ayn.subject','gis-concurrency-target',true);
SELECT set_config('ayn.session_token',repeat('d',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-target3-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $revoked$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM ayn_office.gis_read_geometry_payload(
    'gis-concurrency-workspace','gis-concurrency-target3-mandate',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2'
  );
  IF n<>0 THEN RAISE EXCEPTION 'Revoked dataset scope still returned geometry payload'; END IF;
END;
$revoked$;
ROLLBACK;
