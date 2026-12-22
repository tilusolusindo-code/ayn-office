import type { D1Database } from '@cloudflare/workers-types'
import { hashPassword } from './password'
import { hashToken, opaqueToken } from './repository'

export const setupTokenSeconds = 24 * 60 * 60

/** The caller must already have checked that the actor is allowed to issue links. */
export async function issueSetupToken(db: D1Database, subject: string, issuedBy: string) {
  const token = opaqueToken()
  const tokenHash = await hashToken(token)
  await db.batch([
    // A new link cancels any earlier unused one.
    db.prepare('UPDATE password_setup_tokens SET used_at = unixepoch() WHERE subject = ? AND used_at IS NULL').bind(subject),
    db.prepare(`INSERT INTO password_setup_tokens(token_hash, subject, issued_by, issued_at, expires_at)
      VALUES (?, ?, ?, unixepoch(), unixepoch() + ?)`).bind(tokenHash, subject, issuedBy, setupTokenSeconds),
    db.prepare(`INSERT INTO access_audit(action, actor_subject, target_id, occurred_at)
      VALUES ('password.link.issued', ?, ?, unixepoch())`).bind(issuedBy, subject),
  ])
  return token
}

export async function redeemSetupToken(db: D1Database, token: string, password: string) {
  const tokenHash = await hashToken(token)
  const usable = 'token_hash = ? AND used_at IS NULL AND expires_at > unixepoch()'
  if (!await db.prepare(`SELECT 1 FROM password_setup_tokens WHERE ${usable}`).bind(tokenHash).first()) return false
  const passwordHash = await hashPassword(password)
  const owner = `(SELECT subject FROM password_setup_tokens WHERE ${usable})`
  // One transaction: every statement depends on the token still being unused; the last one consumes it.
  const results = await db.batch([
    db.prepare(`INSERT INTO password_credentials(subject, password_hash, updated_at)
      SELECT subject, ?, unixepoch() FROM password_setup_tokens WHERE ${usable}
      ON CONFLICT(subject) DO UPDATE SET password_hash = excluded.password_hash, updated_at = excluded.updated_at`)
      .bind(passwordHash, tokenHash),
    db.prepare(`UPDATE sessions SET revoked_at = unixepoch() WHERE revoked_at IS NULL AND subject = ${owner}`).bind(tokenHash),
    db.prepare(`INSERT INTO access_audit(action, actor_subject, target_id, occurred_at)
      SELECT 'password.set', subject, subject, unixepoch() FROM password_setup_tokens WHERE ${usable}`).bind(tokenHash),
    db.prepare(`UPDATE password_setup_tokens SET used_at = unixepoch() WHERE ${usable}`).bind(tokenHash),
  ])
  return results[3]!.meta.changes === 1
}
