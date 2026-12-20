#!/usr/bin/env bash
# Native archive transport smoke. Uses generated fixture rows only.
set -euo pipefail
umask 077

image=postgres:17.12-bookworm
work_dir=$(mktemp -d "${TMPDIR:-/tmp}/ayn-pg17-custom.XXXXXXXX")
source_container=
restore_container=
cleanup() {
  for container in "$restore_container" "$source_container"; do
    if [[ -n "$container" ]]; then docker stop --time 2 "$container" >/dev/null 2>&1 || true; fi
  done
  rm -rf -- "$work_dir"
}
trap cleanup EXIT

start_fixture() {
  docker run --detach --rm --pull never --network none --log-driver none \
    --tmpfs /var/lib/postgresql/data:rw,size=256m \
    --env POSTGRES_HOST_AUTH_METHOD=trust "$image" postgres -c listen_addresses=
}

wait_for_final_server() {
  local container=$1
  for ((attempt=0; attempt<45; attempt++)); do
    # During initialization, postgres is still a child of the entrypoint.
    if docker exec "$container" sh -c 'test "$(cat /proc/1/comm)" = postgres && pg_isready -q -U postgres -d postgres'; then
      return
    fi
    sleep 1
  done
  printf '%s\n' 'PostgreSQL fixture did not start.' >&2
  return 1
}

sql() {
  docker exec -i "$1" psql -X -U postgres -d postgres -At -q -v ON_ERROR_STOP=1
}

# This command only uses the local Docker socket and never publishes a port.
source_container=$(start_fixture)
restore_container=$(start_fixture)
[[ "$source_container" != "$restore_container" ]]
wait_for_final_server "$source_container"
wait_for_final_server "$restore_container"

for container in "$source_container" "$restore_container"; do
  test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$container")" = none
  sql "$container" <<'SQL'
CREATE ROLE fixture_owner NOLOGIN;
CREATE ROLE fixture_reader NOLOGIN;
CREATE ROLE fixture_outsider NOLOGIN;
SQL
done

sql "$source_container" <<'SQL'
CREATE SCHEMA ayn_office AUTHORIZATION fixture_owner;
CREATE TABLE ayn_office.backup_fixture (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  payload text NOT NULL
);
ALTER TABLE ayn_office.backup_fixture OWNER TO fixture_owner;
INSERT INTO ayn_office.backup_fixture (payload) VALUES ('agenda-sintetis'), ('dokumen-sintetis');
ALTER TABLE ayn_office.backup_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE ayn_office.backup_fixture FORCE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA ayn_office TO fixture_reader, fixture_outsider;
GRANT SELECT ON ayn_office.backup_fixture TO fixture_reader, fixture_outsider;
CREATE POLICY fixture_reader_select ON ayn_office.backup_fixture FOR SELECT TO fixture_reader USING (true);
SQL

mkdir -m 700 "$work_dir/gpg"
openssl rand -hex 32 > "$work_dir/fixture-passphrase"
archive="$work_dir/fixture.dump.gpg"
gpg_fixture() {
  gpg --no-options --homedir "$work_dir/gpg" --batch --quiet --no-tty \
    --pinentry-mode loopback --passphrase-fd 3 "$@" 3<"$work_dir/fixture-passphrase"
}

docker exec "$source_container" pg_dump -U postgres -d postgres --no-password \
  --format=custom --schema=ayn_office |
  gpg_fixture --symmetric --cipher-algo AES256 --output "$archive"
test -s "$archive"
gpg_fixture --decrypt "$archive" |
  docker exec -i "$restore_container" pg_restore --list >/dev/null
gpg_fixture --decrypt "$archive" |
  docker exec -i "$restore_container" pg_restore -U postgres -d postgres \
    --no-password --single-transaction --exit-on-error

fixture_signature() {
  sql "$1" <<'SQL' | sha256sum | cut -d' ' -f1
COPY (SELECT id, payload FROM ayn_office.backup_fixture ORDER BY id) TO STDOUT;
SELECT last_value, is_called FROM ayn_office.backup_fixture_id_seq;
SELECT relowner::regrole, relrowsecurity, relforcerowsecurity, relacl
FROM pg_class WHERE oid='ayn_office.backup_fixture'::regclass;
SQL
}
test "$(fixture_signature "$source_container")" = "$(fixture_signature "$restore_container")"
reader_count=$(sql "$restore_container" <<'SQL'
SET ROLE fixture_reader;
SELECT count(*) FROM ayn_office.backup_fixture;
SQL
)
outsider_count=$(sql "$restore_container" <<'SQL'
SET ROLE fixture_outsider;
SELECT count(*) FROM ayn_office.backup_fixture;
SQL
)
test "$reader_count" = 2
test "$outsider_count" = 0
printf '%s\n' 'PASS: PostgreSQL 17 custom archive, encrypted stream, isolated restore, row digest, sequence, owner/ACL and RLS.'
