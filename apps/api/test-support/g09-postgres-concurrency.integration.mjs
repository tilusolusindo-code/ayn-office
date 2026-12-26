import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import postgres from 'postgres'

const url = process.env.G09_DATABASE_URL
if (!url) throw new Error('G09_DATABASE_URL is required')

const admin = postgres(url, { max: 2, onnotice: () => {} })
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

const pause = (ms) => new Promise((resolvePause) => setTimeout(resolvePause, ms))

async function main() {
  const first = await admin.reserve()
  const second = await admin.reserve()
  try {
    for (const migration of migrations) {
      const source = await readFile(resolve(process.cwd(), 'database/postgres', migration), 'utf8')
      await first.unsafe(source)
    }

    await first.unsafe(`
      INSERT INTO ayn_office.workspaces(id,name) VALUES ('g09-w','G09 concurrency fixture');
      INSERT INTO ayn_office.identities(subject,email,active) VALUES
        ('g09-owner','g09-owner@example.invalid',true),
        ('g09-assistant','g09-assistant@example.invalid',true),
        ('g09-target','g09-target@example.invalid',true);
      INSERT INTO ayn_office.access_events(workspace_id,id,name)
        VALUES ('g09-w','g09-event','G09 synthetic event');
      INSERT INTO ayn_office.mandates
        (id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at)
      VALUES
        ('g09-root','g09-owner','g09-w',NULL,NULL,'owner',NULL,1,${expiresAt + 600}),
        ('g09-assistant-mandate','g09-assistant','g09-w',NULL,NULL,'assistant','g09-root',1,${expiresAt + 500}),
        ('g09-target-mandate','g09-target','g09-w','g09-event',NULL,'event_lead','g09-assistant-mandate',1,${expiresAt + 300});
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

    // The first transaction has executed the function but deliberately retains its
    // workspace lock. A separate PostgreSQL backend must block until that transaction ends.
    await pause(250)
    if (secondSettled) {
      throw new Error('Second backend did not wait for the workspace lock held by the first transaction')
    }

    await first.unsafe('COMMIT')
    const secondResult = await secondAttempt
    if (secondResult[0]?.outcome !== 'not_found') {
      throw new Error(`Second transaction expected not_found; received ${secondResult[0]?.outcome}`)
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
          WHERE action='mandate.revoked' AND target_id='g09-target-mandate') AS revoke_audits
    `)
    if (Number(state.replacement_count) !== 1 || Number(state.race_count) !== 0 ||
        state.target_revoked !== true || Number(state.role_change_audits) !== 1 ||
        Number(state.revoke_audits) !== 0) {
      throw new Error(`Unexpected final state: ${JSON.stringify(state)}`)
    }

    console.log('PASS: two independent PostgreSQL backends serialized the role transition; exactly one replacement and one role-change audit committed.')
  } finally {
    await first.unsafe('ROLLBACK').catch(() => {})
    await second.unsafe('ROLLBACK').catch(() => {})
    first.release()
    second.release()
    await admin.end()
  }
}

await main()
