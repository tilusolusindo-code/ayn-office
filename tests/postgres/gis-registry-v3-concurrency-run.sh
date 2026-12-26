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



# Target mandate revocation wins workspace serialization; queued grant must revalidate target.
psqlx <<'SQL' >"$tmp/target-revoke-seed.log"
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT result FROM ayn_office.gis_grant_dataset_scope(
  'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee51',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee52',
  'gis-concurrency-target-mandate',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
  'target_revoke_race_seed'
);
COMMIT;
SQL
cat >"$tmp/target-revoke-a.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
DO $ BEGIN
  PERFORM 1 FROM ayn_office.workspaces WHERE id='gis-concurrency-workspace' FOR UPDATE;
  PERFORM 1 FROM ayn_office.mandates WHERE id='gis-concurrency-target-mandate' FOR UPDATE;
  PERFORM pg_sleep(1.5);
  UPDATE ayn_office.mandates SET revoked_at=ayn_office.epoch_seconds()
  WHERE id='gis-concurrency-target-mandate' AND revoked_at IS NULL;
END $;
COMMIT;
SQL
cat >"$tmp/target-revoke-b.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $
BEGIN
  BEGIN
    PERFORM * FROM ayn_office.gis_grant_dataset_scope(
      'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee53',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee54',
      'gis-concurrency-target-mandate',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
      'grant_after_target_revoke'
    );
    RAISE EXCEPTION 'Grant unexpectedly succeeded after target mandate revocation';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: queued grant rejected after target mandate revocation';
  END;
END;
$;
COMMIT;
SQL
psqlx -f "$tmp/target-revoke-a.sql" >"$tmp/target-revoke-a.log" &
a=$!
sleep 0.2
psqlx -f "$tmp/target-revoke-b.sql" >"$tmp/target-revoke-b.log" 2>&1 &
b=$!
wait "$a"
wait "$b"
grep -Fq 'PASS: queued grant rejected after target mandate revocation' "$tmp/target-revoke-b.log"
target_late_grant_count="$(psqlx -c "SELECT count(*) FROM ayn_office.gis_mandate_dataset_scope_events WHERE workspace_id='gis-concurrency-workspace' AND request_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee54' AND action='granted'")"
test "$target_late_grant_count" = "0"
echo "PASS: target mandate revoke-vs-grant race (queued grant rejected; no late grant event)"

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


# Actor mandate revocation wins workspace serialization; queued command must re-authenticate actor.
cat >"$tmp/actor-revoke-a.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
DO $$ BEGIN
  PERFORM 1 FROM ayn_office.workspaces WHERE id='gis-concurrency-workspace' FOR UPDATE;
  PERFORM 1 FROM ayn_office.mandates WHERE id='gis-concurrency-owner-mandate' FOR UPDATE;
  PERFORM pg_sleep(1.5);
  UPDATE ayn_office.mandates SET revoked_at=ayn_office.epoch_seconds()
  WHERE id='gis-concurrency-owner-mandate' AND revoked_at IS NULL;
END $$;
COMMIT;
SQL
cat >"$tmp/actor-revoke-b.sql" <<'SQL'
BEGIN;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $$
BEGIN
  BEGIN
    PERFORM * FROM ayn_office.gis_grant_dataset_scope(
      'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeee61',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee62',
      'gis-concurrency-target2-mandate',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
      'grant_after_actor_revoke'
    );
    RAISE EXCEPTION 'GIS grant unexpectedly succeeded after actor mandate revocation';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: queued GIS command rejected after actor mandate revocation';
  END;
END;
$$;
COMMIT;
SQL
psqlx -f "$tmp/actor-revoke-a.sql" >"$tmp/actor-revoke-a.log" &
a=$!
sleep 0.2
psqlx -f "$tmp/actor-revoke-b.sql" >"$tmp/actor-revoke-b.log" 2>&1 &
b=$!
wait "$a"
wait "$b"
grep -Fq 'PASS: queued GIS command rejected after actor mandate revocation' "$tmp/actor-revoke-b.log"
actor_late_grant_count="$(psqlx -c "SELECT count(*) FROM ayn_office.gis_mandate_dataset_scope_events WHERE workspace_id='gis-concurrency-workspace' AND request_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee62' AND action='granted'")"
test "$actor_late_grant_count" = "0"
echo "PASS: actor mandate revoke-vs-grant race (queued command rejected; no late grant event)"
