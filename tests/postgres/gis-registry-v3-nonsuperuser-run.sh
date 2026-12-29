#!/usr/bin/env bash
# GIS Registry V3 — full migration sequence executed by a NON-SUPERUSER role on a disposable PostgreSQL.
# Mirrors the privileges of Supabase's `postgres` (CREATEROLE, no SUPERUSER; role creation grants only ADMIN, no SET).
# Stages: baseline 0001-0059 -> snapshot -> migrations 0060-0063 -> regression/ownership/privilege checks -> mutation control ->
# fail-closed re-run -> existing V3 SQL suites + races -> rollback refusal with data -> clean rollback round trip.
# Never touches any staging or production database. Requires a harness superuser only to create fixtures and inspect the catalog.
set -euo pipefail
cd "$(dirname "$0")/../.."

: "${PGHOST:=127.0.0.1}"; : "${PGPORT:=5432}"; : "${PGUSER:=postgres}"; : "${PGPASSWORD:=postgres}"
: "${EXECUTOR:=ayn_migrator}"; : "${EXECUTOR_PASSWORD:=migrator-ci-only}"
export PGHOST PGPORT PGUSER PGPASSWORD
DBA=ayn_gis_nonsuper_a; DBB=ayn_gis_nonsuper_b
# Numbered migrations only: 0001-0059 are the baseline, 0060-0063 are GIS Registry V3. Each file runs exactly once per database.
mapfile -t ALL_MIGRATIONS < <(ls database/postgres/0[0-9][0-9][0-9]_*.sql | sort)
BASELINE=(); V3=()
for m in "${ALL_MIGRATIONS[@]}"; do n=$((10#$(basename "$m" | cut -c1-4))); if [ "$n" -le 59 ]; then BASELINE+=("$m"); else V3+=("$m"); fi; done
[ "${#V3[@]}" -eq 4 ] || { echo "FAIL: expected exactly four V3 migrations (0060-0063), found ${#V3[@]}"; exit 1; }
for i in 0 1 2 3; do case "$(basename "${V3[$i]}")" in 006$i\_*) ;; *) echo "FAIL: V3 migration order is not 0060..0063"; exit 1;; esac; done
ROLLBACK=database/postgres/rollback/0060_0063_gis_registry_v3_pre_data_rollback.sql
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
harness() { psql -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }
as_exec() { PGUSER="$EXECUTOR" PGPASSWORD="$EXECUTOR_PASSWORD" psql -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }
pass() { echo "PASS: $*"; }
fail() { echo "FAIL: $*"; exit 1; }
snapshot() { harness -d "$1" -f tests/postgres/gis-registry-v3-catalog-snapshot.sql >"$2"; }
sql_version="$(harness -d postgres -c 'SHOW server_version')"; echo "PostgreSQL $sql_version"

reset_roles() {
  for r in ayn_gis_read_definer ayn_gis_ingest_definer ayn_gis_registry_definer ayn_gis_target_lookup_definer \
           ayn_staging_iam_agenda ayn_staging_push_runner ayn_gis_probe_runtime; do
    harness -d postgres -c "DROP ROLE IF EXISTS $r" 2>/dev/null || true
  done
}
fresh_db() { # $1 = database name
  harness -d postgres -c "DROP DATABASE IF EXISTS $1" -c "CREATE DATABASE $1 OWNER $EXECUTOR"
  harness -d "$1" -v executor="$EXECUTOR" -f tests/postgres/supabase-platform-stubs.sql
  for f in "${BASELINE[@]}"; do as_exec -d "$1" -f "$f" >/dev/null || fail "baseline migration $f failed for non-superuser executor"; done
}
apply_v3() { for f in "${V3[@]}"; do as_exec -d "$1" -f "$f" >/dev/null || fail "$f failed for non-superuser executor"; done; }

# Executor: CREATEROLE and CREATEDB like Supabase's postgres, but neither SUPERUSER nor BYPASSRLS.
harness -d postgres -c "DROP DATABASE IF EXISTS $DBA" -c "DROP DATABASE IF EXISTS $DBB"
reset_roles; harness -d postgres -c "DROP ROLE IF EXISTS $EXECUTOR"
harness -d postgres -c "CREATE ROLE $EXECUTOR LOGIN PASSWORD '$EXECUTOR_PASSWORD' NOSUPERUSER CREATEROLE CREATEDB NOBYPASSRLS"

# ---------------------------------------------------------------- A. upgrade path
fresh_db "$DBA"
pass "baseline 0001-0059 applied by non-superuser $EXECUTOR"
n_tables="$(harness -d $DBA -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='ayn_office' AND c.relkind='r'")"
n_rls="$(harness -d $DBA -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='ayn_office' AND c.relkind='r' AND c.relrowsecurity")"
n_pol="$(harness -d $DBA -c "SELECT count(*) FROM pg_policies WHERE schemaname='ayn_office'")"
echo "baseline: tables=$n_tables rls=$n_rls policies=$n_pol"
[ "$n_tables/$n_rls/$n_pol" = "86/85/136" ] || fail "baseline shape differs from the verified staging snapshot (86/85/136)"
snapshot $DBA "$tmp/pre.txt"
apply_v3 $DBA
pass "migrations 0060-0063 applied in order by non-superuser $EXECUTOR on top of 0059"
snapshot $DBA "$tmp/post.txt"
python3 tests/postgres/gis-registry-v3-catalog-regression.py "$tmp/pre.txt" "$tmp/post.txt"

harness -d $DBA -v executor="$EXECUTOR" -f tests/postgres/gis-registry-v3-nonsuperuser-privileges.sql | tail -1

# Mutation control: a lingering SET/INHERIT membership must make the privilege suite fail.
harness -d $DBA -c "GRANT ayn_gis_read_definer TO $EXECUTOR WITH SET TRUE, INHERIT FALSE"
if harness -d $DBA -v executor="$EXECUTOR" -f tests/postgres/gis-registry-v3-nonsuperuser-privileges.sql >/dev/null 2>&1; then
  fail "privilege suite did not detect a lingering SET membership"
fi
harness -d $DBA -c "REVOKE SET OPTION FOR ayn_gis_read_definer FROM $EXECUTOR"
harness -d $DBA -v executor="$EXECUTOR" -f tests/postgres/gis-registry-v3-nonsuperuser-privileges.sql >/dev/null
pass "mutation control: lingering SET membership is detected, and the clean state passes again"

# Fail-closed re-run: numbered migrations are single-shot, so a second run must abort and leave the catalog untouched.
for f in "${V3[@]}"; do
  if as_exec -d $DBA -f "$f" >/dev/null 2>&1; then fail "re-running $f unexpectedly succeeded"; fi
done
snapshot $DBA "$tmp/rerun.txt"; diff -q "$tmp/post.txt" "$tmp/rerun.txt" >/dev/null || fail "failed re-run changed the catalog"
pass "re-running every V3 migration fails closed and leaves the catalog byte-identical"

# ---------------------------------------------------------------- B. existing V3 suites on the non-superuser-built database
export PGDATABASE=$DBA
for t in definer-role geometry-storage acl-smoke positive-session lifecycle; do
  harness -f "tests/postgres/gis-registry-v3-$t.sql" >/dev/null || fail "gis-registry-v3-$t.sql"
done
pass "definer-role, geometry-storage, acl-smoke, positive-session and lifecycle suites"
bash tests/postgres/gis-registry-v3-concurrency-run.sh | tail -3
harness -d $DBA -v executor="$EXECUTOR" -f tests/postgres/gis-registry-v3-nonsuperuser-privileges.sql >/dev/null
pass "privileges unchanged after the full acceptance workload"

# ---------------------------------------------------------------- C. rollback
snapshot $DBA "$tmp/with-data.txt"
if as_exec -d $DBA -f $ROLLBACK >"$tmp/refused.log" 2>&1; then
  fail "rollback ran although V3 tables hold data"
fi
grep -q "rollback refused" "$tmp/refused.log" || fail "rollback refusal did not name the guard"
snapshot $DBA "$tmp/after-refusal.txt"; diff -q "$tmp/with-data.txt" "$tmp/after-refusal.txt" >/dev/null || fail "refused rollback changed the catalog"
pass "rollback refuses once V3 holds data (append-only history) and changes nothing"

unset PGDATABASE
# Roles are cluster-wide: release database A (and its role privileges) before building database B from scratch.
harness -d postgres -c "DROP DATABASE $DBA"; reset_roles
fresh_db "$DBB"; snapshot $DBB "$tmp/b-pre.txt"; apply_v3 $DBB
as_exec -d $DBB -f $ROLLBACK >/dev/null || fail "pre-data rollback failed"
snapshot $DBB "$tmp/b-rolled.txt"; diff "$tmp/b-pre.txt" "$tmp/b-rolled.txt" >/dev/null || fail "rollback did not restore the exact pre-V3 catalog"
pass "pre-data rollback restores the exact pre-V3 catalog (tables, functions, policies, ACLs, roles, memberships)"
apply_v3 $DBB
harness -d $DBB -v executor="$EXECUTOR" -f tests/postgres/gis-registry-v3-nonsuperuser-privileges.sql >/dev/null
pass "round trip: V3 re-applies cleanly after rollback and passes the privilege suite"

harness -d postgres -c "DROP DATABASE $DBB"
reset_roles; harness -d postgres -c "DROP ROLE IF EXISTS $EXECUTOR"
echo "PASS: GIS Registry V3 non-superuser migration acceptance"
