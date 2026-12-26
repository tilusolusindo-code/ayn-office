#!/usr/bin/env bash
set -euo pipefail

: "${PGHOST:=127.0.0.1}"
: "${PGPORT:=5432}"
: "${PGDATABASE:=ayn_gis_test}"
: "${PGUSER:=postgres}"
: "${PGPASSWORD:=postgres}"
export PGHOST PGPORT PGDATABASE PGUSER PGPASSWORD

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
psqlx() { psql -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }

psqlx -f tests/postgres/gis-registry-v3-concurrency-setup.sql >"$tmp/setup.log"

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
