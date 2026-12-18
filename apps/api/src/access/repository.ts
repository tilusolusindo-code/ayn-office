import type { D1Database } from '@cloudflare/workers-types'
import type { AccessRole } from '@ayn/contracts'
import type { AccessIdentity } from './identity'

export interface MandateRow {
  id: string
  workspace_id: string
  workspace_name: string
  event_id: string | null
  event_name: string | null
  division_id: string | null
  division_name: string | null
  role: AccessRole
  expires_at: number
}

export function mapMandates(rows:MandateRow[]) {
  return rows.map((row) => ({
    id: row.id, workspaceId: row.workspace_id, workspaceName: row.workspace_name,
    eventId: row.event_id, eventName: row.event_name, divisionId: row.division_id,
    divisionName: row.division_name, role: row.role, expiresAt: new Date(row.expires_at * 1000).toISOString(),
  }))
}

const encode = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
export const opaqueToken = () => encode(crypto.getRandomValues(new Uint8Array(32)))
export async function hashToken(token: string) {
  return encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))))
}

export function accessRepository(db: D1Database) {
  return {
    async acceptInvitation(identity: AccessIdentity, token: string) {
      const tokenHash = await hashToken(token)
      const { subject, email } = identity

      // The update and its trigger create the identity, mandate and audit in one statement.
      const claim = await db.prepare(`
        UPDATE invitations SET accepted_at = unixepoch(), accepted_subject = ?
        WHERE id = (SELECT id FROM redeemable_invitations WHERE token_hash = ? AND email = ?)
          AND NOT EXISTS (
            SELECT 1 FROM identities
            WHERE (subject = ? AND email <> ?) OR (email = ? AND subject <> ?)
          )
        RETURNING id
      `).bind(subject, tokenHash, email, subject, email, email, subject).first<{ id: string }>()
      return claim !== null
    },

    async startSession(identity: AccessIdentity, idHash: string, expiresAt: number) {
      const [session] = await db.batch([
        db.prepare(`
          INSERT INTO sessions(id_hash, subject, started_at, expires_at)
          SELECT ?, identities.subject, unixepoch(), ?
          FROM identities
          WHERE subject = ? AND email = ? AND ? > unixepoch()
            AND EXISTS (SELECT 1 FROM active_mandates WHERE subject = identities.subject)
        `).bind(idHash, expiresAt, identity.subject, identity.email, expiresAt),
        db.prepare(`
          INSERT INTO access_audit(action, actor_subject, occurred_at)
          SELECT 'session.started', subject, unixepoch() FROM sessions WHERE id_hash = ?
        `).bind(idHash),
      ])
      return session?.meta.changes === 1
    },

    async revokeSession(idHash: string) {
      await db.batch([
        db.prepare(`
          INSERT INTO access_audit(action, actor_subject, occurred_at)
          SELECT 'session.revoked', subject, unixepoch() FROM sessions
          WHERE id_hash = ? AND revoked_at IS NULL AND expires_at > unixepoch()
        `).bind(idHash),
        db.prepare(`
          UPDATE sessions SET revoked_at = unixepoch()
          WHERE id_hash = ? AND revoked_at IS NULL AND expires_at > unixepoch()
        `).bind(idHash),
      ])
    },

    async listMandates(identity: AccessIdentity, idHash: string) {
      const { results } = await db.prepare(`
        SELECT m.id, m.workspace_id, w.name AS workspace_name,
          m.event_id, e.name AS event_name, m.division_id, d.name AS division_name, m.role, m.expires_at
        FROM sessions AS s
        JOIN identities AS i ON i.subject = s.subject
        JOIN active_mandates AS m ON m.subject = i.subject
        JOIN workspaces AS w ON w.id = m.workspace_id
        LEFT JOIN access_events AS e ON e.workspace_id = m.workspace_id AND e.id = m.event_id
        LEFT JOIN access_divisions AS d ON d.workspace_id = m.workspace_id AND d.event_id = m.event_id AND d.id = m.division_id
        WHERE s.id_hash = ? AND i.subject = ? AND i.email = ?
          AND s.revoked_at IS NULL AND s.expires_at > unixepoch()
        ORDER BY m.workspace_id, m.event_id, m.division_id, m.id
        LIMIT 100
      `).bind(idHash, identity.subject, identity.email).all<MandateRow>()
      return mapMandates(results)
    },

    async canReadScope(identity: AccessIdentity, idHash: string, workspaceId: string, eventId: string | null, divisionId: string | null) {
      // Authorize only existing scopes, containing the requested scope by workspace, event and division.
      return Boolean(await db.prepare(`
        SELECT 1 FROM sessions AS s
        JOIN identities AS i ON i.subject = s.subject
        JOIN active_mandates AS m ON m.subject = i.subject
        WHERE s.id_hash = ?1 AND i.subject = ?2 AND i.email = ?3
          AND s.revoked_at IS NULL AND s.expires_at > unixepoch()
          AND m.workspace_id = ?4
          AND (m.event_id IS NULL OR m.event_id = ?5)
          AND (m.division_id IS NULL OR m.division_id = ?6)
          AND (?5 IS NULL OR EXISTS (SELECT 1 FROM access_events WHERE workspace_id = ?4 AND id = ?5))
          AND (?6 IS NULL OR EXISTS (SELECT 1 FROM access_divisions WHERE workspace_id = ?4 AND event_id = ?5 AND id = ?6))
        LIMIT 1
      `).bind(idHash, identity.subject, identity.email, workspaceId, eventId, divisionId).first())
    },
  }
}
