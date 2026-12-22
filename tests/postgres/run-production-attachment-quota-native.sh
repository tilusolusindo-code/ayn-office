#!/usr/bin/env bash
# Synthetic QA only. Always create a fresh database; never accept an existing DSN.
set -euo pipefail
cd "$(dirname "$0")/../.."
pg_home="${AYN_NATIVE_PG_HOME:?Set AYN_NATIVE_PG_HOME to the root with bin/initdb, bin/pg_ctl and lib}"
pg_home="$(cd "$pg_home" && pwd)"
test -x "$pg_home/bin/initdb"
test -x "$pg_home/bin/pg_ctl"
scratch="$(mktemp -d)"
trap '"$pg_home/bin/pg_ctl" -D "$scratch/data" -m fast stop >/dev/null 2>&1 || true; rm -rf -- "$scratch"' EXIT
export LD_LIBRARY_PATH="$pg_home/lib:${LD_LIBRARY_PATH:-}"
export AYN_QUOTA_QA_PORT="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')"
export AYN_QUOTA_QA_PASSWORD="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(24).toString("hex"))')"
printf '%s\n' "$AYN_QUOTA_QA_PASSWORD" > "$scratch/pwfile"
chmod 600 "$scratch/pwfile"
"$pg_home/bin/initdb" -D "$scratch/data" --no-locale -E UTF8 -A scram-sha-256 --pwfile="$scratch/pwfile" -U ayn_quota_qa >/dev/null
rm -f -- "$scratch/pwfile"
"$pg_home/bin/pg_ctl" -D "$scratch/data" -o "-c unix_socket_directories='' -c listen_addresses=127.0.0.1 -p $AYN_QUOTA_QA_PORT" -l "$scratch/pg.log" -w start >/dev/null
node --input-type=module - <<'JS'
import postgres from './apps/api/node_modules/postgres/src/index.js'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { strict as assert } from 'node:assert'
const config={host:'127.0.0.1',port:Number(process.env.AYN_QUOTA_QA_PORT),user:'ayn_quota_qa',
  password:process.env.AYN_QUOTA_QA_PASSWORD,database:'postgres',ssl:false,max:1,connect_timeout:5}
const setup=postgres(config)
const clients=Array.from({length:20},()=>postgres(config))
try {
  await setup.unsafe(readFileSync('database/postgres/proposals/production_attachment_admission.sql','utf8'))
  for (const [label,expected] of [['actor',3],['workspace',6],['global',3]]) {
    const responses=await Promise.all(clients.map(async client=>{
      const actor=label==='actor'?'one-actor':randomUUID()
      const workspace=label==='workspace'?'one-workspace':randomUUID()
      const [row]=await client`select ayn_attachment_gate.reserve(${randomUUID()},${actor},${workspace},1) as admitted`
      return row.admitted
    }))
    assert.equal(responses.filter(Boolean).length,expected,label)
    console.log(label,expected,'admitted across 20 PostgreSQL connections')
  }
} finally {
  await Promise.all([setup.end({timeout:5}),...clients.map(client=>client.end({timeout:5}))])
}
JS
