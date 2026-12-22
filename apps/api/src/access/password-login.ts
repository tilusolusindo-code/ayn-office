import type { D1Database } from '@cloudflare/workers-types'
import { hashPassword, verifyPassword } from './password'
import { hashToken, opaqueToken } from './repository'

export const sessionSeconds = 8 * 60 * 60
const windowSeconds = 15 * 60
const maxAttempts = 5

// Unknown accounts are checked against this, so they take as long as known ones.
let decoy: Promise<string> | undefined

export async function passwordLogin(db: D1Database, email: string, password: string) {
  // Count and record in one statement so parallel requests cannot pass the limit.
  const attempt = await db.prepare(`INSERT INTO login_attempts(email, attempted_at)
    SELECT ?1, unixepoch() WHERE (SELECT COUNT(*) FROM login_attempts
      WHERE email = ?1 AND attempted_at > unixepoch() - ?2) < ?3`)
    .bind(email, windowSeconds, maxAttempts).run()
  if (attempt.meta.changes !== 1) return { status: 'limited' } as const

  const account = await db.prepare(`SELECT i.subject, c.password_hash FROM identities AS i
    JOIN password_credentials AS c ON c.subject = i.subject WHERE i.email = ?`)
    .bind(email).first<{ subject: string; password_hash: string }>()
  decoy ??= hashPassword(opaqueToken())
  const valid = await verifyPassword(password, account?.password_hash ?? await decoy)
  if (!account || !valid) return { status: 'rejected' } as const

  const token = opaqueToken()
  const idHash = await hashToken(token)
  const [session] = await db.batch([
    // The hash must be unchanged, so a password reset during this request wins.
    db.prepare(`INSERT INTO sessions(id_hash, subject, started_at, expires_at)
      SELECT ?, subject, unixepoch(), unixepoch() + ? FROM password_credentials
      WHERE subject = ? AND password_hash = ?
        AND EXISTS (SELECT 1 FROM active_mandates WHERE subject = password_credentials.subject)`)
      .bind(idHash, sessionSeconds, account.subject, account.password_hash),
    db.prepare(`INSERT INTO access_audit(action, actor_subject, occurred_at)
      SELECT 'session.started.password', subject, unixepoch() FROM sessions WHERE id_hash = ?`).bind(idHash),
  ])
  if (session!.meta.changes !== 1) return { status: 'rejected' } as const
  await db.prepare('DELETE FROM login_attempts WHERE email = ?').bind(email).run()
  return { status: 'ok', token } as const
}

/** At most 20 login requests per address in 15 minutes, whatever email is tried. */
export async function allowAddress(db: D1Database, address: string) {
  const key = `ip:${address}`
  const result = await db.prepare(`INSERT INTO login_attempts(email, attempted_at)
    SELECT ?1, unixepoch() WHERE (SELECT COUNT(*) FROM login_attempts
      WHERE email = ?1 AND attempted_at > unixepoch() - ?2) < 20`).bind(key, windowSeconds).run()
  return result.meta.changes === 1
}

/** Only an owner may issue links, and only for people in a workspace they own. */
export async function linkTarget(db: D1Database, actorSubject: string, idHash: string, email: string) {
  const row = await db.prepare(`SELECT target.subject FROM sessions AS s
    JOIN active_mandates AS owner ON owner.subject = s.subject AND owner.role = 'owner'
    JOIN active_mandates AS member ON member.workspace_id = owner.workspace_id
    JOIN identities AS target ON target.subject = member.subject
    WHERE s.id_hash = ? AND s.subject = ? AND s.revoked_at IS NULL AND s.expires_at > unixepoch()
      AND target.email = ? LIMIT 1`).bind(idHash, actorSubject, email).first<{ subject: string }>()
  return row?.subject
}
