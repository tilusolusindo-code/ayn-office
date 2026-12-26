#!/usr/bin/env bash
set -euo pipefail

: "${PGHOST:=127.0.0.1}"
: "${PGPORT:=5432}"
: "${PGDATABASE:=ayn_gis_test}"
: "${PGUSER:=postgres}"
: "${PGPASSWORD:=postgres}"
export PGHOST PGPORT PGDATABASE PGUSER PGPASSWORD

tmp="$(mktemp -d)"
trap 'status=$?; if [ "$status" -ne 0 ]; then echo "FAIL: PostgreSQL GIS harness; preserving failure evidence before cleanup"; for f in "$tmp"/*.log; do [ -f "$f" ] || continue; echo "--- $f"; cat "$f"; done; fi; rm -rf "$tmp"' EXIT
psqlx() { psql -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }

psqlx -f tests/postgres/gis-registry-v3-concurrency-setup.sql >"$tmp/setup.log"

# Verify the integrated exact-target ancestry helper and its dedicated definer boundary.
# Verify the isolated exact-target lookup boundary after fixtures and definer roles exist.
# This runs only in the disposable PostgreSQL 17.12 CI database.
psqlx -f tests/postgres/gis-registry-v3-exact-target-lookup-prototype.sql >"$tmp/exact-target-lookup.log"
echo "PASS: isolated exact-target lookup primitive (app denial, exact workspace-bound read, context cleanup)"
psqlx -f tests/postgres/gis-registry-v3-grantee-metadata-denial.sql >"$tmp/grantee-metadata-denial.log"
echo "PASS: delegated grantee cannot enumerate registry metadata; owner retains governance visibility"
psqlx -f tests/postgres/gis-registry-v3-read-authorization.sql >"$tmp/read-authorization.log"
echo "PASS: exact selected-mandate dataset/version read authorization and forged-context denial"

psqlx -f tests/postgres/gis-registry-v3-geometry-integration.sql >"$tmp/geometry-integration.log"
echo "PASS: persisted geometry checksum, read, audit, immutability, ingestion eligibility, and revoke integration"

cat >"$tmp/create-a.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
DO $$ BEGIN
  PERFORM 1 FROM ayn_office.workspaces WHERE id='gis-concurrency-workspace' FOR UPDATE;
  PERFORM pg_sleep(1.5);
END $$;
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT result FROM ayn_office.gis_create_dataset(
  'gis-concurrency-workspace','77777777-7777-4777-8777-777777777777',
  'administrative_boundary','Synthetic producer','Synthetic steward','Synthetic portal',
  'concurrency-source','Concurrency dataset','https://example.invalid/concurrency'
);
COMMIT;
SQL
cat >"$tmp/create-b.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT result FROM ayn_office.gis_create_dataset(
  'gis-concurrency-workspace','77777777-7777-4777-8777-777777777777',
  'administrative_boundary','Synthetic producer','Synthetic steward','Synthetic portal',
  'concurrency-source','Concurrency dataset','https://example.invalid/concurrency'
);
COMMIT;
SQL

cat >"$tmp/submit-a.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
DO $$ BEGIN
  PERFORM 1 FROM ayn_office.workspaces WHERE id='gis-concurrency-workspace' FOR UPDATE;
  PERFORM pg_sleep(1.5);
END $$;
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT result FROM ayn_office.gis_submit_dataset_version(
  'gis-concurrency-workspace','77777777-7777-4777-8777-777777777777',
  '88888888-8888-4888-8888-888888888888','99999999-9999-4999-8999-999999999991',
  'synthetic-release-1',DATE '2026-01-01',
  'https://example.invalid/concurrency-artifact.geojson',
  'https://example.invalid/concurrency-metadata.json',
  'concurrency-source','Synthetic producer','Synthetic steward','Synthetic portal',
  TIMESTAMPTZ '2026-01-01 00:00:00+00',TIMESTAMPTZ '2026-01-01 00:00:00+00',
  'Synthetic permission record','https://example.invalid/license',
  'permission_granted',ARRAY['view_service','query_service']::text[],
  ARRAY['view_service']::text[],'Synthetic attribution',
  DATE '2026-01-01',NULL,'EPSG:4326','GeoJSON',1,
  repeat('a',64),NULL,NULL,NULL,'concurrency_submit'
);
COMMIT;
SQL
cat >"$tmp/submit-b.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT result FROM ayn_office.gis_submit_dataset_version(
  'gis-concurrency-workspace','77777777-7777-4777-8777-777777777777',
  '88888888-8888-4888-8888-888888888888','99999999-9999-4999-8999-999999999991',
  'synthetic-release-1',DATE '2026-01-01',
  'https://example.invalid/concurrency-artifact.geojson',
  'https://example.invalid/concurrency-metadata.json',
  'concurrency-source','Synthetic producer','Synthetic steward','Synthetic portal',
  TIMESTAMPTZ '2026-01-01 00:00:00+00',TIMESTAMPTZ '2026-01-01 00:00:00+00',
  'Synthetic permission record','https://example.invalid/license',
  'permission_granted',ARRAY['view_service','query_service']::text[],
  ARRAY['view_service']::text[],'Synthetic attribution',
  DATE '2026-01-01',NULL,'EPSG:4326','GeoJSON',1,
  repeat('a',64),NULL,NULL,NULL,'concurrency_submit'
);
COMMIT;
SQL

# A holds the workspace row lock while B enters the same command. The second
# session must wait, then observe and replay the first committed operation.
psqlx -f "$tmp/create-a.sql" >"$tmp/create-a.log" &
a=$!
sleep 0.2
psqlx -f "$tmp/create-b.sql" >"$tmp/create-b.log" &
b=$!
wait "$a"
wait "$b"
grep -Fxq 'created' "$tmp/create-a.log"
grep -Fxq 'replayed' "$tmp/create-b.log"

# Repeat the two-session race for version submission and request-id replay.
psqlx -f "$tmp/submit-a.sql" >"$tmp/submit-a.log" &
a=$!
sleep 0.2
psqlx -f "$tmp/submit-b.sql" >"$tmp/submit-b.log" &
b=$!
wait "$a"
wait "$b"
grep -Fxq 'submitted' "$tmp/submit-a.log"
grep -Fxq 'replayed' "$tmp/submit-b.log"




# Approval evidence negative cases: empty, malformed shape, unknown binding,
# and actor/session not authorized for the workspace. All fail before decision insert.
psqlx <<'SQL' >"$tmp/approval-evidence-negative.log"
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $evidence_negative$
DECLARE evidence jsonb;
BEGIN
  BEGIN
    PERFORM * FROM ayn_office.gis_decide_dataset_version(
      'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee51',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee52','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee6a',
      'approved_for_uat','empty_evidence','{}'::jsonb
    );
    RAISE EXCEPTION 'Empty evidence unexpectedly accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    RAISE NOTICE 'PASS: empty approval evidence rejected';
  END;
  BEGIN
    PERFORM * FROM ayn_office.gis_decide_dataset_version(
      'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee51',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee52','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee6b',
      'approved_for_uat','malformed_evidence','[]'::jsonb
    );
    RAISE EXCEPTION 'Malformed evidence unexpectedly accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    RAISE NOTICE 'PASS: malformed approval evidence rejected';
  END;
  BEGIN
    PERFORM * FROM ayn_office.gis_decide_dataset_version(
      'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee51',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee52','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee6c',
      'approved_for_uat','unknown_evidence',
      '{"license":"00000000-0000-4000-8000-000000000000","permission":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee62","attribution":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee63","checksum":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee64","crs":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee65","topology":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee66","feature_codes":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee67","source_metadata":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee68"}'::jsonb
    );
    RAISE EXCEPTION 'Unknown evidence reference unexpectedly accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    RAISE NOTICE 'PASS: unknown approval evidence reference rejected';
  END;
END;
$evidence_negative$;
COMMIT;
SQL
grep -Fq 'PASS: empty approval evidence rejected' "$tmp/approval-evidence-negative.log"
grep -Fq 'PASS: malformed approval evidence rejected' "$tmp/approval-evidence-negative.log"
grep -Fq 'PASS: unknown approval evidence reference rejected' "$tmp/approval-evidence-negative.log"
echo "PASS: approval evidence empty/malformed/unknown negative tests"

psqlx <<'SQL' >"$tmp/approval-actor-negative.log"
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-target',true);
SELECT set_config('ayn.session_token',repeat('c',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-target8-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $actor_negative$
BEGIN
  BEGIN
    PERFORM * FROM ayn_office.gis_decide_dataset_version(
      'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee51',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee52','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee6d',
      'approved_for_uat','unauthorized_actor',
      '{"license":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee61","permission":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee62","attribution":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee63","checksum":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee64","crs":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee65","topology":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee66","feature_codes":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee67","source_metadata":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee68"}'::jsonb
    );
    RAISE EXCEPTION 'Unauthorized actor unexpectedly approved dataset';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: unauthorized approval actor rejected';
  END;
END;
$actor_negative$;
ROLLBACK;
SQL
grep -Fq 'PASS: unauthorized approval actor rejected' "$tmp/approval-actor-negative.log"
echo "PASS: approval evidence cannot bypass actor/session/mandate authorization"

# Race A: approval and ingestion serialize on the same workspace FOR UPDATE
# lock acquired by gis_require_registry_actor(). We use two independent psql
# processes plus pg_stat_activity/pg_blocking_pids to prove actual overlap.

cat >"$tmp/approval-first-a.sql" <<'SQL'
BEGIN;
SET application_name='gis-race-approval-first-a';
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT * FROM ayn_office.gis_decide_dataset_version(
 'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee51',
 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee52','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee69',
 'approved_for_uat','race_a_approval_first',
 '{"license":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee61","permission":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee62","attribution":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee63","checksum":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee64","crs":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee65","topology":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee66","feature_codes":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee67","source_metadata":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee68"}'::jsonb
);
\echo APPROVAL_TX_HELD
SELECT pg_sleep(2);
COMMIT;
SQL
cat >"$tmp/approval-first-b.sql" <<'SQL'
BEGIN;
SET application_name='gis-race-approval-first-b';
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT ayn_office.gis_store_geometry_payload(
 'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee51',
 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee52',
 '{"type":"FeatureCollection","features":[{"type":"Feature","id":"race-a","properties":{},"geometry":{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]]}}]}'::jsonb,
 '{"features":[{"geometry":{"coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]],"type":"Polygon"},"id":"race-a","properties":{},"type":"Feature"}],"type":"FeatureCollection"}',
 1,5,encode(sha256(convert_to('{"features":[{"geometry":{"coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]],"type":"Polygon"},"id":"race-a","properties":{},"type":"Feature"}],"type":"FeatureCollection"}','UTF8')),'hex'),
 octet_length('{"features":[{"geometry":{"coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]],"type":"Polygon"},"id":"race-a","properties":{},"type":"Feature"}],"type":"FeatureCollection"}'),
 'ayn-geojson-polygon-v1'
);
COMMIT;
SQL
psqlx -f "$tmp/approval-first-a.sql" >"$tmp/approval-first-a.log" &
a=$!
for _ in $(seq 1 100); do grep -Fq 'APPROVAL_TX_HELD' "$tmp/approval-first-a.log" && break; sleep 0.05; done
grep -Fq 'APPROVAL_TX_HELD' "$tmp/approval-first-a.log"
psqlx -f "$tmp/approval-first-b.sql" >"$tmp/approval-first-b.log" 2>&1 &
b=$!
blocked=0
for _ in $(seq 1 100); do
  blocked="$(psqlx -c "SELECT count(*) FROM pg_stat_activity b WHERE b.application_name='gis-race-approval-first-b' AND b.wait_event_type='Lock' AND pg_blocking_pids(b.pid) @> ARRAY(SELECT a.pid FROM pg_stat_activity a WHERE a.application_name='gis-race-approval-first-a')")"
  [ "$blocked" = "1" ] && break
  sleep 0.05
done
test "$blocked" = "1"
wait "$a"
if wait "$b"; then echo "FAIL: ingestion unexpectedly succeeded after approval commit"; exit 1; fi
psqlx -c "SELECT count(*) FROM ayn_office.gis_dataset_geometry_payloads WHERE dataset_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee51' AND version_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee52'" | grep -Fxq '0'
psqlx -c "SELECT count(*) FROM ayn_office.gis_dataset_decisions WHERE dataset_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee51' AND version_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee52' AND action='approved_for_uat' AND actor_subject='gis-concurrency-owner'" | grep -Fxq '1'
echo "PASS: Race A approval-first; ingestion blocked on workspace lock and denied after approval commit"

# Ingestion-first: its workspace lock serializes the approval attempt. Once
# ingestion commits, approval may proceed, but ingestion has not written a decision.
cat >"$tmp/ingestion-first-a.sql" <<'SQL'
BEGIN;
SET application_name='gis-race-ingestion-first-a';
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT ayn_office.gis_store_geometry_payload(
 'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee51',
 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee52',
 '{"type":"FeatureCollection","features":[{"type":"Feature","id":"race-a","properties":{},"geometry":{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]]}}]}'::jsonb,
 '{"features":[{"geometry":{"coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]],"type":"Polygon"},"id":"race-a","properties":{},"type":"Feature"}],"type":"FeatureCollection"}',
 1,5,encode(sha256(convert_to('{"features":[{"geometry":{"coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]],"type":"Polygon"},"id":"race-a","properties":{},"type":"Feature"}],"type":"FeatureCollection"}','UTF8')),'hex'),
 octet_length('{"features":[{"geometry":{"coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]],"type":"Polygon"},"id":"race-a","properties":{},"type":"Feature"}],"type":"FeatureCollection"}'),
 'ayn-geojson-polygon-v1'
);
\echo INGESTION_TX_HELD
SELECT pg_sleep(2);
COMMIT;
SQL
cat >"$tmp/ingestion-first-b.sql" <<'SQL'
BEGIN;
SET application_name='gis-race-ingestion-first-b';
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT * FROM ayn_office.gis_decide_dataset_version(
 'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee51',
 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee52','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee70',
 'approved_for_uat','race_a_ingestion_first',
 '{"license":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee61","permission":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee62","attribution":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee63","checksum":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee64","crs":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee65","topology":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee66","feature_codes":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee67","source_metadata":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeee68"}'::jsonb
);
COMMIT;
SQL
psqlx -f "$tmp/ingestion-first-a.sql" >"$tmp/ingestion-first-a.log" &
a=$!
for _ in $(seq 1 100); do grep -Fq 'INGESTION_TX_HELD' "$tmp/ingestion-first-a.log" && break; sleep 0.05; done
grep -Fq 'INGESTION_TX_HELD' "$tmp/ingestion-first-a.log"
psqlx -f "$tmp/ingestion-first-b.sql" >"$tmp/ingestion-first-b.log" 2>&1 &
b=$!
blocked=0
for _ in $(seq 1 100); do
  blocked="$(psqlx -c "SELECT count(*) FROM pg_stat_activity b WHERE b.application_name='gis-race-ingestion-first-b' AND b.wait_event_type='Lock' AND pg_blocking_pids(b.pid) @> ARRAY(SELECT a.pid FROM pg_stat_activity a WHERE a.application_name='gis-race-ingestion-first-a')")"
  [ "$blocked" = "1" ] && break
  sleep 0.05
done
test "$blocked" = "1"
wait "$a"
wait "$b"
grep -Fq 'approved_for_uat' "$tmp/ingestion-first-b.log"
psqlx -c "SELECT count(*) FROM ayn_office.gis_dataset_geometry_payloads WHERE dataset_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee51' AND version_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee52'" | grep -Fxq '1'
psqlx -c "SELECT count(*) FROM ayn_office.gis_dataset_decisions WHERE dataset_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee51' AND version_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee52' AND action='approved_for_uat' AND actor_subject='gis-concurrency-owner'" | grep -Fxq '1'
psqlx -c "SELECT count(*) FROM ayn_office.gis_dataset_decisions WHERE dataset_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee51' AND version_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee52' AND action='submitted'" | grep -Fxq '1'
echo "PASS: Race A ingestion-first; approval waited, then committed against the stored immutable payload"

# Archive must serialize behind a concurrent submission and reject while that
# submission remains unresolved. Use a second synthetic dataset in this fixture.
psqlx <<'SQL' >"$tmp/archive-submit-create.log"
SELECT set_config('ayn.subject','gis-concurrency-owner',false);
SELECT set_config('ayn.session_token',repeat('a',64),false);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',false);
SET ROLE ayn_staging_iam_agenda;
SELECT result FROM ayn_office.gis_create_dataset(
  'gis-concurrency-workspace','aaaaaaaa-7777-4777-8777-777777777777',
  'administrative_boundary','Synthetic producer','Synthetic steward','Synthetic portal',
  'archive-submit-race','Archive-submit race dataset','https://example.invalid/archive-submit'
);
RESET ROLE;
SQL

cat >"$tmp/submit-archive-race.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
DO $submit_race$ BEGIN
  PERFORM 1 FROM ayn_office.workspaces WHERE id='gis-concurrency-workspace' FOR UPDATE;
  PERFORM pg_sleep(1.5);
END $submit_race$;
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT result FROM ayn_office.gis_submit_dataset_version(
  'gis-concurrency-workspace','aaaaaaaa-7777-4777-8777-777777777777',
  'bbbbbbbb-8888-4888-8888-888888888888','cccccccc-9999-4999-8999-999999999991',
  'synthetic-release-archive-race',DATE '2026-01-01',
  'https://example.invalid/archive-race.geojson',
  'https://example.invalid/archive-race-metadata.json',
  'archive-submit-race','Synthetic producer','Synthetic steward','Synthetic portal',
  TIMESTAMPTZ '2026-01-01 00:00:00+00',TIMESTAMPTZ '2026-01-01 00:00:00+00',
  'Synthetic permission record','https://example.invalid/license',
  'permission_granted',ARRAY['view_service','query_service']::text[],
  ARRAY['view_service']::text[],'Synthetic attribution',
  DATE '2026-01-01',NULL,'EPSG:4326','GeoJSON',1,
  repeat('d',64),NULL,NULL,NULL,'archive_submit_race'
);
COMMIT;
SQL
cat >"$tmp/archive-race.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $race$
DECLARE outcome text;
BEGIN
  BEGIN
    SELECT result INTO outcome FROM ayn_office.gis_archive_dataset(
      'gis-concurrency-workspace','aaaaaaaa-7777-4777-8777-777777777777',
      'dddddddd-dddd-4ddd-8ddd-ddddddddddd1','archive_during_pending_submit'
    );
    RAISE EXCEPTION 'Archive unexpectedly succeeded during pending submission';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    RAISE NOTICE 'PASS: archive blocked while version submission is pending';
  END;
END;
$race$;
COMMIT;
SQL

psqlx -f "$tmp/submit-archive-race.sql" >"$tmp/submit-archive-race.log" &
a=$!
sleep 0.2
psqlx -f "$tmp/archive-race.sql" >"$tmp/archive-race.log" 2>&1 &
b=$!
wait "$a"
wait "$b"
grep -Fxq 'submitted' "$tmp/submit-archive-race.log"
grep -Fq 'PASS: archive blocked while version submission is pending' "$tmp/archive-race.log"

echo "PASS: two-session dataset create race (created/replayed)"
echo "PASS: two-session version submit race (submitted/replayed)"


# Scope revoke request-id replay race. Session A owns the workspace lock while
# session B queues; B must observe the committed event and return replayed.
cat >"$tmp/revoke-same-a.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
DO $$ BEGIN
  PERFORM 1 FROM ayn_office.workspaces WHERE id='gis-concurrency-workspace' FOR UPDATE;
  PERFORM pg_sleep(1.5);
END $$;
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT result FROM ayn_office.gis_revoke_dataset_scope(
  'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee21',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee22',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5','concurrent_same_request'
);
COMMIT;
SQL
cat >"$tmp/revoke-same-b.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT result FROM ayn_office.gis_revoke_dataset_scope(
  'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee21',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee22',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5','concurrent_same_request'
);
COMMIT;
SQL
psqlx -f "$tmp/revoke-same-a.sql" >"$tmp/revoke-same-a.log" &
a=$!
sleep 0.2
psqlx -f "$tmp/revoke-same-b.sql" >"$tmp/revoke-same-b.log" &
b=$!
wait "$a"
wait "$b"
grep -Fxq 'revoked' "$tmp/revoke-same-a.log"
grep -Fxq 'replayed' "$tmp/revoke-same-b.log"
revoke_count="$(psqlx -c "SELECT count(*) FROM ayn_office.gis_mandate_dataset_scope_events WHERE workspace_id='gis-concurrency-workspace' AND action='revoked' AND grant_event_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5'")"
test "$revoke_count" = "1"

# Same request ID with a changed payload must not create a second event.
psqlx <<'SQL' >"$tmp/revoke-changed-payload.log" 2>&1
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $$
BEGIN
  BEGIN
    PERFORM * FROM ayn_office.gis_revoke_dataset_scope(
      'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee21',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee22',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5','changed_payload'
    );
    RAISE EXCEPTION 'Changed-payload revoke replay unexpectedly succeeded';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'PASS: changed-payload request replay rejected';
  END;
END;
$$;
ROLLBACK;
SQL
grep -Fq 'PASS: changed-payload request replay rejected' "$tmp/revoke-changed-payload.log"

echo "PASS: two-session scope revoke request replay (revoked/replayed; one event)"
echo "PASS: changed-payload scope revoke replay rejected"


# Two distinct request IDs racing to revoke the same grant: exactly one event wins.
psqlx <<'SQL' >"$tmp/revoke-distinct-grant.log"
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT result FROM ayn_office.gis_grant_dataset_scope(
  'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee31',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee32',
  'gis-concurrency-owner-mandate',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
  'distinct_request_revoke_race'
);
COMMIT;
SQL

cat >"$tmp/revoke-distinct-a.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
DO $$ BEGIN
  PERFORM 1 FROM ayn_office.workspaces WHERE id='gis-concurrency-workspace' FOR UPDATE;
  PERFORM pg_sleep(1.5);
END $$;
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT result FROM ayn_office.gis_revoke_dataset_scope(
  'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee33',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee34',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee31','distinct_request_a'
);
COMMIT;
SQL
cat >"$tmp/revoke-distinct-b.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $$
BEGIN
  BEGIN
    PERFORM * FROM ayn_office.gis_revoke_dataset_scope(
      'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee35',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee36',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee31','distinct_request_b'
    );
    RAISE EXCEPTION 'Second distinct-request revoke unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    RAISE NOTICE 'PASS: competing distinct-request revoke rejected';
  END;
END;
$$;
COMMIT;
SQL
psqlx -f "$tmp/revoke-distinct-a.sql" >"$tmp/revoke-distinct-a.log" &
a=$!
sleep 0.2
psqlx -f "$tmp/revoke-distinct-b.sql" >"$tmp/revoke-distinct-b.log" 2>&1 &
b=$!
wait "$a"
wait "$b"
grep -Fxq 'revoked' "$tmp/revoke-distinct-a.log"
grep -Fq 'PASS: competing distinct-request revoke rejected' "$tmp/revoke-distinct-b.log"
distinct_revoke_count="$(psqlx -c "SELECT count(*) FROM ayn_office.gis_mandate_dataset_scope_events WHERE workspace_id='gis-concurrency-workspace' AND action='revoked' AND grant_event_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee31'")"
test "$distinct_revoke_count" = "1"
echo "PASS: two-session distinct-request revoke race (one revoked; one conflict; one event)"



# Cross-subject exact-target authorization is covered by the dedicated lifecycle test
# appended below; the legacy blocker marker is intentionally retired.

# This lifecycle test shares the approved scope fixture. Run it before the
# following archive race permanently archives that dataset.
# Cross-subject scope authorization integration check.
psqlx -f tests/postgres/gis-registry-v3-cross-subject-scope.sql >"$tmp/cross-subject-scope.log"
echo "PASS: cross-subject scope lifecycle"

# Geometry read/revoke races. Every pair below uses two independent psql
# processes/connections. The read transaction deliberately remains open after
# the authorized function returns, so its FOR SHARE lock must block revoke.
cat >"$tmp/geometry-read-a.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-target',true);
SELECT set_config('ayn.session_token',repeat('c',64),true);
SELECT set_config('ayn.mandate',:'mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT count(*) FROM ayn_office.gis_read_geometry_payload(
  'gis-concurrency-workspace',:'mandate',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2'
);
\echo READ_LOCK_HELD
SELECT pg_sleep(1.5);
COMMIT;
SQL

# Mandate revoke: read wins, revoke blocks on workspace FOR UPDATE then commits.
cat >"$tmp/mandate-revoke.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
WITH parent AS (
 SELECT m.* FROM ayn_office.active_mandates m
 JOIN ayn_office.identities i ON i.subject=m.subject
 JOIN ayn_office.sessions s ON s.subject=i.subject
 WHERE s.id_hash=encode(sha256(convert_to(repeat('a',64),'UTF8')),'hex')
   AND i.subject='gis-concurrency-owner' AND i.email='gis-concurrency-owner@example.invalid'
   AND m.id='gis-concurrency-owner-mandate'
   AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
)
SELECT w.id FROM ayn_office.workspaces w JOIN parent p ON p.workspace_id=w.id FOR UPDATE OF w;
UPDATE ayn_office.mandates SET revoked_at=ayn_office.epoch_seconds()
WHERE id=:'target' AND revoked_at IS NULL RETURNING id;
COMMIT;
SQL

# C: mandate read-first. Revoke must wait for the read transaction, then later
# reads with the same selected mandate must return zero rows.
psqlx -v mandate=gis-concurrency-target4-mandate -f "$tmp/geometry-read-a.sql" >"$tmp/mandate-read-first.log" &
a=$!
for _ in $(seq 1 100); do grep -Fq 'READ_LOCK_HELD' "$tmp/mandate-read-first.log" && break; sleep 0.05; done
grep -Fq 'READ_LOCK_HELD' "$tmp/mandate-read-first.log"
start="$(date +%s%N)"
psqlx -v target=gis-concurrency-target4-mandate -f "$tmp/mandate-revoke.sql" >"$tmp/mandate-revoke-after-read.log" &
b=$!
wait "$a"; wait "$b"
elapsed="$((($(date +%s%N)-start)/1000000))"
test "$elapsed" -ge 1000
grep -Fxq '1' "$tmp/mandate-read-first.log"
psqlx <<'SQL' >"$tmp/mandate-read-after-revoke.log"
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-target',true);
SELECT set_config('ayn.session_token',repeat('c',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-target4-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT count(*) FROM ayn_office.gis_read_geometry_payload(
 'gis-concurrency-workspace','gis-concurrency-target4-mandate',
 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2'
);
ROLLBACK;
SQL
grep -Fxq '0' "$tmp/mandate-read-after-revoke.log"
echo "PASS: geometry read-vs-mandate revoke (read lock first; revoke waited; next read denied)"

# D: mandate revoke commits first; the independent read must be denied.
psqlx -v target=gis-concurrency-target5-mandate -f "$tmp/mandate-revoke.sql" >"$tmp/mandate-revoke-first.log"
psqlx <<'SQL' >"$tmp/mandate-read-after-first-revoke.log"
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-target',true);
SELECT set_config('ayn.session_token',repeat('c',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-target5-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT count(*) FROM ayn_office.gis_read_geometry_payload(
 'gis-concurrency-workspace','gis-concurrency-target5-mandate',
 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2'
);
ROLLBACK;
SQL
grep -Fxq '0' "$tmp/mandate-read-after-first-revoke.log"
echo "PASS: geometry read-vs-mandate revoke (revoke commit first; read denied)"

# Dataset scope revoke: independent target6/target7 grants. Read transaction
# holds FOR SHARE; scope command must wait on its FOR UPDATE workspace lock.
cat >"$tmp/scope-revoke.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT result FROM ayn_office.gis_revoke_dataset_scope(
 'gis-concurrency-workspace',:'event',:'request',:'grant_event',:'reason'
);
COMMIT;
SQL
psqlx -v mandate=gis-concurrency-target6-mandate -f "$tmp/geometry-read-a.sql" >"$tmp/scope-read-first.log" &
a=$!
for _ in $(seq 1 100); do grep -Fq 'READ_LOCK_HELD' "$tmp/scope-read-first.log" && break; sleep 0.05; done
grep -Fq 'READ_LOCK_HELD' "$tmp/scope-read-first.log"
start="$(date +%s%N)"
psqlx -v event=eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeb0 \
  -v request=eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeb1 \
  -v grant_event=eeeeeeee-eeee-4eee-8eee-eeeeeeeeeead \
  -v reason=geometry_scope_read_first -f "$tmp/scope-revoke.sql" >"$tmp/scope-revoke-after-read.log" &
b=$!
wait "$a"; wait "$b"
elapsed="$((($(date +%s%N)-start)/1000000))"
test "$elapsed" -ge 1000
grep -Fxq '1' "$tmp/scope-read-first.log"
psqlx <<'SQL' >"$tmp/scope-read-after-revoke.log"
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-target',true);
SELECT set_config('ayn.session_token',repeat('c',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-target6-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT count(*) FROM ayn_office.gis_read_geometry_payload(
 'gis-concurrency-workspace','gis-concurrency-target6-mandate',
 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2'
);
ROLLBACK;
SQL
grep -Fxq '0' "$tmp/scope-read-after-revoke.log"
echo "PASS: geometry read-vs-scope revoke (read lock first; revoke waited; next read denied)"

# E: scope revoke commits first, and a separate connection cannot retrieve payload.
psqlx -v event=eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeb2 \
  -v request=eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeb3 \
  -v grant_event=eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeaf \
  -v reason=geometry_scope_revoke_first -f "$tmp/scope-revoke.sql" >"$tmp/scope-revoke-first.log"
psqlx <<'SQL' >"$tmp/scope-read-after-first-revoke.log"
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-target',true);
SELECT set_config('ayn.session_token',repeat('c',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-target7-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT count(*) FROM ayn_office.gis_read_geometry_payload(
 'gis-concurrency-workspace','gis-concurrency-target7-mandate',
 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2'
);
ROLLBACK;
SQL
grep -Fxq '0' "$tmp/scope-read-after-first-revoke.log"
echo "PASS: geometry read-vs-scope revoke (revoke commit first; read denied)"



# Archive wins the dataset-row lock; a queued grant must re-check archived state.
cat >"$tmp/archive-before-grant-a.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
DO $$ BEGIN
  -- Match production command lock order: workspace first, then dataset.
  PERFORM 1 FROM ayn_office.workspaces
  WHERE id='gis-concurrency-workspace'
  FOR UPDATE;
  PERFORM 1 FROM ayn_office.gis_datasets
  WHERE workspace_id='gis-concurrency-workspace'
    AND dataset_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1'
  FOR UPDATE;
  PERFORM pg_sleep(1.5);
END $$;
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT result FROM ayn_office.gis_archive_dataset(
  'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee41','archive_before_queued_grant'
);
COMMIT;
SQL
cat >"$tmp/archive-before-grant-b.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $$
BEGIN
  BEGIN
    PERFORM * FROM ayn_office.gis_grant_dataset_scope(
      'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee42',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee43',
      'gis-concurrency-owner-mandate',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
      'grant_after_archive'
    );
    RAISE EXCEPTION 'Grant unexpectedly succeeded after dataset archive';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    RAISE NOTICE 'PASS: queued grant rejected after archive';
  END;
END;
$$;
COMMIT;
SQL
psqlx -f "$tmp/archive-before-grant-a.sql" >"$tmp/archive-before-grant-a.log" &
a=$!
sleep 0.2
psqlx -f "$tmp/archive-before-grant-b.sql" >"$tmp/archive-before-grant-b.log" 2>&1 &
b=$!
wait "$a"
wait "$b"
grep -Fxq 'archived' "$tmp/archive-before-grant-a.log"
grep -Fq 'PASS: queued grant rejected after archive' "$tmp/archive-before-grant-b.log"
late_grant_count="$(psqlx -c "SELECT count(*) FROM ayn_office.gis_mandate_dataset_scope_events WHERE workspace_id='gis-concurrency-workspace' AND request_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee43' AND action='granted'")"
test "$late_grant_count" = "0"
echo "PASS: archive-vs-grant race (archive wins; queued grant rejected; no late grant event)"

# Actual PostgreSQL delegation repository mutation path (the same parent CTE,
# workspace lock, and guarded UPDATE used by postgresDelegation.revokeMandate)
# races a GIS scope grant. This is DB-level execution of the real repository SQL
# path; the authenticated Worker DELETE route remains covered separately by Vitest.
cat >"$tmp/api-mandate-revoke-a.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
WITH parent AS (
  SELECT m.* FROM ayn_office.active_mandates m
  JOIN ayn_office.identities i ON i.subject=m.subject
  JOIN ayn_office.sessions s ON s.subject=i.subject
  WHERE s.id_hash=encode(sha256(convert_to(repeat('a',64),'UTF8')),'hex')
    AND i.subject='gis-concurrency-owner'
    AND i.email='gis-concurrency-owner@example.invalid'
    AND m.id='gis-concurrency-owner-mandate'
    AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
    AND EXISTS (SELECT 1 FROM ayn_office.access_delegation_rules r WHERE r.parent_role=m.role)
)
SELECT w.id FROM ayn_office.workspaces w
JOIN parent p ON p.workspace_id=w.id
FOR UPDATE OF w;
SELECT pg_sleep(1.5);
WITH parent AS (
  SELECT m.* FROM ayn_office.active_mandates m
  JOIN ayn_office.identities i ON i.subject=m.subject
  JOIN ayn_office.sessions s ON s.subject=i.subject
  WHERE s.id_hash=encode(sha256(convert_to(repeat('a',64),'UTF8')),'hex')
    AND i.subject='gis-concurrency-owner'
    AND i.email='gis-concurrency-owner@example.invalid'
    AND m.id='gis-concurrency-owner-mandate'
    AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
    AND EXISTS (SELECT 1 FROM ayn_office.access_delegation_rules r WHERE r.parent_role=m.role)
)
UPDATE ayn_office.mandates SET revoked_at=ayn_office.epoch_seconds()
WHERE id=(
  SELECT m.id FROM parent p
  JOIN ayn_office.active_mandates m ON m.parent_id=p.id
  WHERE m.id='gis-concurrency-target2-mandate'
)
RETURNING id;
COMMIT;
SQL
cat >"$tmp/api-mandate-revoke-b.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $body$
BEGIN
  BEGIN
    PERFORM * FROM ayn_office.gis_grant_dataset_scope(
      'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee81',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee82',
      'gis-concurrency-target2-mandate',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
      'grant_after_api_mandate_revoke'
    );
    RAISE EXCEPTION 'GIS scope grant unexpectedly succeeded after repository mandate revoke';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: queued GIS grant rejected after repository mandate revoke';
  END;
END;
$body$;
COMMIT;
SQL
psqlx -f "$tmp/api-mandate-revoke-a.sql" >"$tmp/api-mandate-revoke-a.log" &
a=$!
sleep 0.2
psqlx -f "$tmp/api-mandate-revoke-b.sql" >"$tmp/api-mandate-revoke-b.log" 2>&1 &
b=$!
wait "$a"
wait "$b"
grep -Fq 'gis-concurrency-target2-mandate' "$tmp/api-mandate-revoke-a.log"
grep -Fq 'PASS: queued GIS grant rejected after repository mandate revoke' "$tmp/api-mandate-revoke-b.log"
api_revoke_late_grant_count="$(psqlx -c "SELECT count(*) FROM ayn_office.gis_mandate_dataset_scope_events WHERE workspace_id='gis-concurrency-workspace' AND request_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee82' AND action='granted'")"
test "$api_revoke_late_grant_count" = "0"
api_revoke_audit_count="$(psqlx -c "SELECT count(*) FROM ayn_office.access_audit WHERE action='mandate.revoked' AND target_id='gis-concurrency-target2-mandate'")"
test "$api_revoke_audit_count" = "1"
echo "PASS: repository API mandate revoke-vs-GIS grant race (revoke wins; queued grant rejected; no late scope event)"

# Session revocation wins while a GIS command is queued behind the workspace lock.
# This is a database-level session-state race under the application DB role only.
# It is NOT an end-to-end test of the Worker/API revoke endpoint or its authorization
# route. Keep that API-path acceptance separate; do not overstate this DB race.

cat >"$tmp/session-revoke-a.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $$ BEGIN
  PERFORM 1 FROM ayn_office.workspaces
  WHERE id='gis-concurrency-workspace'
  FOR UPDATE;
  PERFORM pg_sleep(1.5);
END $$;
INSERT INTO ayn_office.access_audit(action,actor_subject,occurred_at)
SELECT 'session.revoked',subject,ayn_office.epoch_seconds()
FROM ayn_office.sessions
WHERE id_hash=encode(sha256(convert_to(repeat('a',64),'UTF8')),'hex')
  AND revoked_at IS NULL AND expires_at>ayn_office.epoch_seconds();
UPDATE ayn_office.sessions SET revoked_at=ayn_office.epoch_seconds()
WHERE id_hash=encode(sha256(convert_to(repeat('a',64),'UTF8')),'hex')
  AND revoked_at IS NULL AND expires_at>ayn_office.epoch_seconds();
COMMIT;
SQL
cat >"$tmp/session-revoke-b.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $$
BEGIN
  BEGIN
    PERFORM * FROM ayn_office.gis_create_dataset(
      'gis-concurrency-workspace',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee71',
      'administrative_boundary',
      'Synthetic producer','Synthetic steward','Synthetic portal',
      'session-revoke-race','Session revoke race','https://example.invalid/session-revoke'
    );
    RAISE EXCEPTION 'GIS command unexpectedly succeeded after session revocation';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: queued GIS command rejected after session revocation';
  END;
END;
$$;
COMMIT;
SQL
psqlx -f "$tmp/session-revoke-a.sql" >"$tmp/session-revoke-a.log" &
a=$!
sleep 0.2
psqlx -f "$tmp/session-revoke-b.sql" >"$tmp/session-revoke-b.log" 2>&1 &
b=$!
wait "$a"
wait "$b"
grep -Fq 'PASS: queued GIS command rejected after session revocation' "$tmp/session-revoke-b.log"
session_revoked_count="$(psqlx -c "SELECT count(*) FROM ayn_office.sessions WHERE id_hash=encode(sha256(convert_to(repeat('a',64),'UTF8')),'hex') AND revoked_at IS NOT NULL")"
test "$session_revoked_count" = "1"
session_late_dataset_count="$(psqlx -c "SELECT count(*) FROM ayn_office.gis_datasets WHERE workspace_id='gis-concurrency-workspace' AND dataset_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee71'")"
test "$session_late_dataset_count" = "0"
echo "PASS: DB-level session-state revoke-vs-GIS-command race (queued command rejected; no dataset created; Worker/API endpoint not exercised)"



