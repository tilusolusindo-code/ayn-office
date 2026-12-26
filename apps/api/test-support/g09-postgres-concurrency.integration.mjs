import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import postgres from 'postgres'

const url = process.env.G09_DATABASE_URL
if (!url) throw new Error('G09_DATABASE_URL is required')

const admin = postgres(url, { max: 3, onnotice: () => {} })
const token = 'a'.repeat(64)
const tokenHash = createHash('sha256').update(token).digest('hex')
const expiresAt = Math.floor(Date.now() / 1000) + 3600
const migrations = [
  '0001_iam_foundation.sql', '0003_iam_lifecycle.sql', '0004_pora_events.sql',
  '0005_agenda.sql', '0009_staging_iam_agenda_role.sql', '0011_staging_delegation_role.sql',
  '0022_staging_request_scope.sql', '0053_mandate_role_change.sql',
  '0054_staging_mandate_role_change_role.sql', '0055_mandate_lifecycle_audit_definer.sql',
  '0058_g09_access_hardening.sql', '0059_g09_mandate_transition_locking.sql',
]

async function waitForLock(observer, label) {
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    const [waiting] = await observer.unsafe(`
      SELECT count(*)::int AS count
      FROM pg_stat_activity
      WHERE datname=current_database()
        AND pid<>pg_backend_pid()
        AND wait_event_type='Lock'
    `)
    if (Number(waiting.count) > 0) return
    await new Promise((resolvePause) => setTimeout(resolvePause, 25))
  }
  throw new Error(`${label}: second PostgreSQL backend never appeared waiting on a database lock`)
}

async function main() {
  const first = await admin.reserve()
  const second = await admin.reserve()
  // Observe lock waits from a third backend so the observer is never coupled
  // to either transaction being tested.
  const observer = await admin.reserve()
  try {
    for (const migration of migrations) {
      const source = await readFile(resolve(process.cwd(), 'database/postgres', migration), 'utf8')
      await first.unsafe(source)
    }

    await first.unsafe(`
      INSERT INTO ayn_office.workspaces(id,name) VALUES ('g09-w','G09 concurrency fixture');
      INSERT INTO ayn_office.identities(subject,email,created_at) VALUES
        ('g09-owner','g09-owner@example.invalid',1),
        ('g09-assistant','g09-assistant@example.invalid',1),
        ('g09-target','g09-target@example.invalid',1),
        ('g09-target-race','g09-target-race@example.invalid',1);
      INSERT INTO ayn_office.access_events(workspace_id,id,name)
        VALUES ('g09-w','g09-event','G09 synthetic event');
      INSERT INTO ayn_office.mandates
        (id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at)
      VALUES
        ('g09-root','g09-owner','g09-w',NULL,NULL,'owner',NULL,1,${expiresAt + 600}),
        ('g09-assistant-mandate','g09-assistant','g09-w',NULL,NULL,'assistant','g09-root',1,${expiresAt + 500}),
        ('g09-target-mandate','g09-target','g09-w','g09-event',NULL,'event_lead','g09-assistant-mandate',1,${expiresAt + 300}),
        ('g09-target-revoke-race','g09-target-race','g09-w','g09-event',NULL,'event_lead','g09-assistant-mandate',1,${expiresAt + 300});
    `)
    await first.unsafe(
      'INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,ayn_office.epoch_seconds(),$3)',
      [tokenHash, 'g09-owner', expiresAt],
    )

    const beginAsRuntimeOwner = async (connection) => {
      await connection.unsafe('BEGIN')
      await connection.unsafe('SET LOCAL ROLE ayn_staging_iam_agenda')
      await connection.unsafe(
        "SELECT set_config('ayn.subject','g09-owner',true), " +
        "set_config('ayn.session_token',$1,true), set_config('ayn.mandate','g09-root',true)",
        [token],
      )
    }

    await beginAsRuntimeOwner(first)
    const firstResult = await first.unsafe(
      "SELECT ayn_office.change_mandate_role('g09-root','g09-target-mandate','event_lead','treasurer','g09-replacement') AS outcome",
    )
    if (firstResult[0]?.outcome !== 'changed') {
      throw new Error(`First transaction expected changed; received ${firstResult[0]?.outcome}`)
    }

    await beginAsRuntimeOwner(second)
    let secondSettled = false
    const secondAttempt = second.unsafe(
      "SELECT ayn_office.change_mandate_role('g09-root','g09-target-mandate','event_lead','treasurer','g09-replacement-race') AS outcome",
    ).then((result) => {
      secondSettled = true
      return result
    })

    // Observe PostgreSQL's lock wait directly instead of relying on a timing-only sleep.
    await waitForLock(observer, 'role-change race')
    if (secondSettled) throw new Error('Second backend completed while the first transaction retained its workspace lock')

    await first.unsafe('COMMIT')
    const secondResult = await secondAttempt
    if (secondResult[0]?.outcome !== 'not_found') {
      throw new Error(`Second transaction expected not_found; received ${secondResult[0]?.outcome}`)
    }
    await second.unsafe('COMMIT')

    // Race the role transition against the API's revoke mutation path. The revoke
    // transaction acquires the workspace lock first, then changes the target.
    await beginAsRuntimeOwner(first)
    await first.unsafe("SELECT id FROM ayn_office.workspaces WHERE id='g09-w' FOR UPDATE")
    const revoked = await first.unsafe(
      "UPDATE ayn_office.mandates SET revoked_at=ayn_office.epoch_seconds() WHERE id='g09-target-revoke-race' AND revoked_at IS NULL RETURNING id",
    )
    if (revoked.length !== 1) throw new Error('Revoke transaction did not revoke the race fixture')

    await beginAsRuntimeOwner(second)
    let revokeRaceSettled = false
    const revokeRace = second.unsafe(
      "SELECT ayn_office.change_mandate_role('g09-root','g09-target-revoke-race','event_lead','treasurer','g09-revoke-race-replacement') AS outcome",
    ).then((result) => {
      revokeRaceSettled = true
      return result
    })
    await waitForLock(observer, 'revoke/role-change race')
    if (revokeRaceSettled) throw new Error('Role transition completed while the API revoke transaction retained its workspace lock')
    await first.unsafe('COMMIT')
    const revokeRaceResult = await revokeRace
    if (revokeRaceResult[0]?.outcome !== 'not_found') {
      throw new Error(`Role transition after concurrent revoke expected not_found; received ${revokeRaceResult[0]?.outcome}`)
    }
    await second.unsafe('COMMIT')

    const [state] = await first.unsafe(`
      SELECT
        (SELECT count(*)::int FROM ayn_office.mandates WHERE id='g09-replacement') AS replacement_count,
        (SELECT count(*)::int FROM ayn_office.mandates WHERE id='g09-replacement-race') AS race_count,
        (SELECT revoked_at IS NOT NULL FROM ayn_office.mandates WHERE id='g09-target-mandate') AS target_revoked,
        (SELECT count(*)::int FROM ayn_office.access_audit
          WHERE action='mandate.role_changed' AND previous_mandate_id='g09-target-mandate') AS role_change_audits,
        (SELECT count(*)::int FROM ayn_office.access_audit
          WHERE action='mandate.revoked' AND target_id='g09-target-mandate') AS revoke_audits,
        (SELECT count(*)::int FROM ayn_office.mandates WHERE id='g09-revoke-race-replacement') AS revoke_race_replacement_count,
        (SELECT revoked_at IS NOT NULL FROM ayn_office.mandates WHERE id='g09-target-revoke-race') AS revoke_race_target_revoked,
        (SELECT count(*)::int FROM ayn_office.access_audit
          WHERE action='mandate.revoked' AND target_id='g09-target-revoke-race') AS revoke_race_audits,
        (SELECT count(*)::int FROM ayn_office.access_audit
          WHERE action='mandate.role_changed' AND previous_mandate_id='g09-target-revoke-race') AS revoke_race_role_change_audits
    `)
    if (Number(state.replacement_count) !== 1 || Number(state.race_count) !== 0 ||
        state.target_revoked !== true || Number(state.role_change_audits) !== 1 ||
        Number(state.revoke_audits) !== 0 || Number(state.revoke_race_replacement_count) !== 0 ||
        state.revoke_race_target_revoked !== true || Number(state.revoke_race_audits) !== 1 ||
        Number(state.revoke_race_role_change_audits) !== 0) {
      throw new Error(`Unexpected final state: ${JSON.stringify(state)}`)
    }

    console.log('PASS: PostgreSQL concurrency tests serialized role-change/role-change and revoke/role-change races; exactly one valid transition committed in each case.')
  } finally {
    await first.unsafe('ROLLBACK').catch(() => {})
    await second.unsafe('ROLLBACK').catch(() => {})
    first.release()
    second.release()
    observer.release()
    await admin.end()
  }
}

await main()
