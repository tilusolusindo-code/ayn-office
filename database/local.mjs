import { spawnSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { Miniflare } from 'miniflare'
import { localDatabaseId } from '../configs/database.ts'

const office = fileURLToPath(new URL('../apps/office/', import.meta.url))
const [action, email] = process.argv.slice(2)

function cfLocal(args) {
  const result = spawnSync('pnpm', ['exec', 'cf', 'd1', ...args, '--local'], { cwd: office, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

if (action === 'migrate') {
  cfLocal(['migrations', 'apply', localDatabaseId, '--dir', '../../database/migrations'])
} else if (action === 'invite-owner' && email && /^[a-z0-9][a-z0-9._-]{0,62}@example\.invalid$/.test(email)) {
  const token = randomBytes(32).toString('hex')
  const tokenHash = createHash('sha256').update(token).digest('hex')
  const id = randomUUID()
  const batch = [
    {
      sql: 'INSERT INTO workspaces(id, name) VALUES (?, ?) ON CONFLICT(id) DO NOTHING',
      params: ['office-local', 'Kantor Sintetis'],
    },
    {
      sql: `
        INSERT INTO invitations(id, token_hash, email, workspace_id, role, issued_at, expires_at, membership_expires_at)
        VALUES (?, ?, ?, ?, 'owner', unixepoch(), unixepoch() + 3600, unixepoch() + 86400)
      `,
      params: [id, tokenHash, email, 'office-local'],
    },
    {
      sql: "INSERT INTO access_audit(action, target_id, occurred_at) VALUES ('invitation.issued.local', ?, unixepoch())",
      params: [id],
    },
  ]
  const local = new Miniflare({
    cf: false,
    enableDevRegistry: false,
    resourcePersistencePath: fileURLToPath(new URL('.cloudflare/state/v3/', new URL('../apps/office/', import.meta.url))),
    workers: [{
      config: {
        name: 'ayn-office',
        compatibilityDate: '2026-12-17',
        manifest: {
          mainModule: 'bootstrap.mjs',
          modulesRoot: office,
          modules: { 'bootstrap.mjs': { type: 'esm', contents: 'export default {}' } },
        },
        env: { DB: { type: 'd1', id: localDatabaseId } },
      },
    }],
  })
  try {
    const db = await local.getD1Database('DB')
    await db.batch(batch.map(({ sql, params }) => db.prepare(sql).bind(...params)))
  } finally {
    await local.dispose()
  }
  process.stdout.write(`\nUndangan sintetis (rahasia, berlaku 1 jam): /#undangan=${token}\n`)
} else {
  process.stderr.write('Gunakan migrate atau invite-owner nama@example.invalid.\n')
  process.exitCode = 1
}
