#!/usr/bin/env bash
# Proves migration 0064 on a scratch PostgreSQL only: baseline 0001-0063 as a non-superuser executor, then 0064.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${PGHOST:=127.0.0.1}"; : "${PGPORT:=5432}"; : "${PGUSER:=postgres}"; : "${PGPASSWORD:=postgres}"
EXECUTOR=ayn_migrator; EXECUTOR_PASSWORD=migrator-ci-only; DB=ayn_analytics_proposal
export PGHOST PGPORT PGUSER PGPASSWORD
h() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }
x() { PGUSER=$EXECUTOR PGPASSWORD=$EXECUTOR_PASSWORD psql -X -q -v ON_ERROR_STOP=1 "$@"; }
h -d postgres -c "DROP DATABASE IF EXISTS $DB"
# Roles are cluster-wide; clear leftovers from earlier scratch runs (disposable cluster only).
for r in ayn_gis_read_definer ayn_gis_ingest_definer ayn_gis_registry_definer ayn_gis_target_lookup_definer \
         ayn_staging_iam_agenda ayn_staging_push_runner ayn_gis_probe_runtime; do
  h -d postgres -c "DROP ROLE IF EXISTS $r" 2>/dev/null || true
done
h -d postgres -tc "SELECT 1 FROM pg_roles WHERE rolname='$EXECUTOR'" | grep -q 1 || \
  h -d postgres -c "CREATE ROLE $EXECUTOR LOGIN PASSWORD '$EXECUTOR_PASSWORD' NOSUPERUSER CREATEROLE CREATEDB NOBYPASSRLS"
h -d postgres -c "CREATE DATABASE $DB OWNER $EXECUTOR"
h -d $DB -v executor="$EXECUTOR" -f tests/postgres/supabase-platform-stubs.sql >/dev/null
for f in $(ls database/postgres/0[0-9][0-9][0-9]_*.sql | sort | grep -v 0064_); do x -d $DB -f "$f" >/dev/null; done
x -d $DB -f database/postgres/0064_analytics_snapshots.sql
echo "proposal applied by non-superuser executor"
h -d $DB -f tests/postgres/analytics-snapshots-check.sql
x -d $DB -f database/postgres/rollback/0064_analytics_snapshots_rollback.sql 2>&1 | tail -2 || true
h -d postgres -c "DROP DATABASE $DB"
