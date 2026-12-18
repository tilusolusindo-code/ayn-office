import type { D1Database } from '@cloudflare/workers-types'
import type { DelegatedInvitationCreate, DelegatedInvitationList, DelegatedInvitationsQuery, DelegatedMandateHandover, DelegatedMandateList, DelegatedMandateRenewal, DelegationScopes } from '@ayn/contracts'
import type { AccessIdentity } from './identity'
import { hashToken, opaqueToken } from './repository'

const limit = 20
const utc = (seconds: number) => new Date(seconds * 1000).toISOString()

const authorizedParent = `
  WITH parent AS (
    SELECT m.* FROM active_mandates m
    JOIN identities i ON i.subject = m.subject
    JOIN sessions s ON s.subject = i.subject
    WHERE s.id_hash = ?1 AND i.subject = ?2 AND i.email = ?3 AND m.id = ?4
      AND s.revoked_at IS NULL AND s.expires_at > unixepoch()
      AND EXISTS(SELECT 1 FROM access_delegation_rules r WHERE r.parent_role = m.role)
  )
`

type Invitation = DelegatedInvitationList['entries'][number]
interface InvitationRow {
  id: string
  email: string
  role: Invitation['role']
  event_name: string | null
  division_name: string | null
  status: Invitation['status']
  issued_at: number
  expires_at: number
  membership_expires_at: number
  replaces_mandate_id: string | null
}

interface IssuedRow {
  expires_at: number
  membership_expires_at: number
}

const issuedInvitation = (id: string, token: string, result: IssuedRow) => ({
  id, token, expiresAt: utc(result.expires_at), membershipExpiresAt: utc(result.membership_expires_at),
})

export function delegationRepository(db: D1Database, identity: AccessIdentity, idHash: string, mandateId: string) {
  const actor = [idHash, identity.subject, identity.email, mandateId] as const
  const query = (sql: string) => db.prepare(authorizedParent + sql)
  const activeChild = `
    SELECT child.id FROM parent p JOIN active_mandates child ON child.parent_id = p.id
    WHERE child.id = ?5
  `

  return {
    async canDelegate() {
      return Boolean(await query('SELECT 1 FROM parent').bind(...actor).first())
    },

    async scopes(after?: string): Promise<DelegationScopes | null> {
      const [roles, scopes] = await db.batch([
        query(`
          SELECT r.child_role AS role, r.scope_kind AS scope
          FROM parent p JOIN access_delegation_rules r ON r.parent_role = p.role
        `).bind(...actor),
        query(`
          SELECT id, name FROM (
            SELECT e.id, e.name
            FROM parent p JOIN access_events e ON e.workspace_id = p.workspace_id
            WHERE EXISTS (SELECT 1 FROM access_delegation_rules r WHERE r.parent_role = p.role AND r.scope_kind = 'event')
              AND (?5 IS NULL OR e.id > ?5)
            UNION ALL
            SELECT d.id, d.name
            FROM parent p JOIN access_divisions d ON d.workspace_id = p.workspace_id AND d.event_id = p.event_id
            WHERE EXISTS (SELECT 1 FROM access_delegation_rules r WHERE r.parent_role = p.role AND r.scope_kind = 'division')
              AND (?5 IS NULL OR d.id > ?5)
          ) ORDER BY id LIMIT ?6
        `).bind(...actor, after ?? null, limit + 1),
      ])
      if (!roles?.results.length || !scopes) return null
      const rows = scopes.results as DelegationScopes['options']
      const options = rows.slice(0, limit)
      return {
        roles: roles.results as DelegationScopes['roles'], options,
        next: rows.length > limit ? options.at(-1)!.id : null,
      }
    },

    async list(cursor: DelegatedInvitationsQuery): Promise<DelegatedInvitationList | null> {
      const [permission, invitations] = await db.batch([
        query('SELECT 1 FROM parent').bind(...actor),
        query(`
          SELECT i.id, i.email, i.role, i.issued_at, i.expires_at, i.membership_expires_at, i.replaces_mandate_id,
            e.name AS event_name, d.name AS division_name,
            CASE
              WHEN i.accepted_at IS NOT NULL THEN 'accepted'
              WHEN i.revoked_at IS NOT NULL THEN 'revoked'
              WHEN i.expires_at <= unixepoch() THEN 'expired'
              WHEN i.replaces_mandate_id IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM eligible_mandate_handovers AS h WHERE h.invitation_id = i.id
              ) THEN 'invalidated'
              ELSE 'active'
            END AS status
          FROM parent p JOIN invitations i ON i.parent_id = p.id
          LEFT JOIN access_events e ON e.workspace_id = i.workspace_id AND e.id = i.event_id
          LEFT JOIN access_divisions d ON d.workspace_id = i.workspace_id AND d.event_id = i.event_id AND d.id = i.division_id
          WHERE (?5 IS NULL OR (i.issued_at, i.id) < (?5, ?6))
          ORDER BY i.issued_at DESC, i.id DESC LIMIT ?7
        `).bind(...actor, cursor.beforeAt ? Date.parse(cursor.beforeAt) / 1000 : null, cursor.beforeId ?? null, limit + 1),
      ])
      if (!permission?.results.length || !invitations) return null
      const rows = invitations.results as unknown as InvitationRow[]
      const entries = rows.slice(0, limit).map((row) => ({
        id: row.id, email: row.email, role: row.role, status: row.status,
        replacesMandateId: row.replaces_mandate_id,
        eventName: row.event_name, divisionName: row.division_name,
        issuedAt: utc(row.issued_at), expiresAt: utc(row.expires_at), membershipExpiresAt: utc(row.membership_expires_at),
      }))
      const cursorEntry = rows.length > limit ? entries.at(-1) : undefined
      return { entries, next: cursorEntry ? { at: cursorEntry.issuedAt, id: cursorEntry.id } : null }
    },

    async issue(input: DelegatedInvitationCreate, poraEvent: string | null = null) {
      const id = crypto.randomUUID()
      const token = opaqueToken()
      const tokenHash = await hashToken(token)
      const expiry = Math.floor(Date.parse(input.membershipExpiresAt) / 1000)
      const issued = await query(`
        , eligible AS (
          SELECT p.id AS parent_id, p.workspace_id, r.child_role AS role,
            CASE WHEN r.scope_kind = 'event' THEN ?8 ELSE p.event_id END AS event_id,
            CASE WHEN r.scope_kind = 'division' THEN ?8 ELSE p.division_id END AS division_id
          FROM parent p JOIN access_delegation_rules r ON r.parent_role = p.role AND r.child_role = ?7
          WHERE ?9 > unixepoch() AND ?9 <= p.expires_at AND (
            (r.scope_kind IN ('workspace', 'inherit') AND ?8 IS NULL)
            OR (r.scope_kind = 'event' AND EXISTS (
              SELECT 1 FROM access_events e WHERE e.workspace_id = p.workspace_id AND e.id = ?8
            ))
            OR (r.scope_kind = 'division' AND EXISTS (
              SELECT 1 FROM access_divisions d WHERE d.workspace_id = p.workspace_id AND d.event_id = p.event_id AND d.id = ?8
            ))
          )
        )
        INSERT INTO invitations(
          id, token_hash, email, workspace_id, event_id, division_id, role, parent_id,
          issued_at, expires_at, membership_expires_at
        )
        SELECT ?5, ?6, ?10, e.workspace_id, e.event_id, e.division_id, e.role, e.parent_id,
          unixepoch(), MIN(unixepoch() + 86400, ?9), ?9
        FROM eligible e WHERE (?11 IS NULL OR e.event_id = ?11)
          AND NOT EXISTS (
            SELECT 1 FROM pora_events AS pe JOIN pora_programs AS pp
              ON pp.workspace_id = pe.workspace_id AND pp.id = pe.program_id
            WHERE pe.workspace_id = e.workspace_id AND pe.id = e.event_id
              AND (pe.status IN ('completed','cancelled') OR pp.status IN ('completed','cancelled'))
          ) AND NOT EXISTS (
          SELECT 1 FROM invitations i
          WHERE i.parent_id = e.parent_id AND i.email = ?10 AND i.role = e.role
            AND i.event_id IS e.event_id AND i.division_id IS e.division_id
            AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > unixepoch()
        )
        RETURNING expires_at, membership_expires_at
      `).bind(...actor, id, tokenHash, input.role, input.scopeId, expiry, input.email, poraEvent)
        .first<IssuedRow>()
      return issued ? issuedInvitation(id, token, issued) : null
    },

    async revoke(invitationId: string) {
      return Boolean(await query(`
        UPDATE invitations SET revoked_at = unixepoch()
        WHERE id = ?5 AND parent_id = (SELECT id FROM parent)
          AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > unixepoch()
        RETURNING id
      `).bind(...actor, invitationId).first())
    },

    async listMandates(after?: string): Promise<DelegatedMandateList | null> {
      const [permission, mandates] = await db.batch([
        query('SELECT 1 FROM parent').bind(...actor),
        query(`
          SELECT m.id, i.email, m.role, e.name AS eventName, d.name AS divisionName, m.expires_at
          FROM parent p JOIN active_mandates m ON m.parent_id = p.id
          JOIN identities i ON i.subject = m.subject
          LEFT JOIN access_events e ON e.workspace_id = m.workspace_id AND e.id = m.event_id
          LEFT JOIN access_divisions d ON d.workspace_id = m.workspace_id AND d.event_id = m.event_id AND d.id = m.division_id
          WHERE (?5 IS NULL OR m.id > ?5)
          ORDER BY m.id LIMIT ?6
        `).bind(...actor, after ?? null, limit + 1),
      ])
      if (!permission?.results.length || !mandates) return null
      const rows = mandates.results as unknown as (Omit<DelegatedMandateList['entries'][number], 'expiresAt'> & { expires_at: number })[]
      const entries = rows.slice(0, limit).map(({ expires_at, ...entry }) => ({ ...entry, expiresAt: utc(expires_at) }))
      return { entries, next: rows.length > limit ? entries.at(-1)!.id : null }
    },

    async renewMandate(childId: string, input: DelegatedMandateRenewal) {
      const expected = Date.parse(input.expectedExpiresAt) / 1000
      const expiry = Math.floor(Date.parse(input.expiresAt) / 1000)
      const updated = await query(`
        UPDATE mandates SET expires_at = ?7
        WHERE id = (${activeChild}) AND expires_at = ?6 AND ?7 > expires_at
          AND ?7 <= (SELECT expires_at FROM parent)
        RETURNING id
      `).bind(...actor, childId, expected, expiry).first()
      if (updated) return 'renewed'
      return await query(activeChild).bind(...actor, childId).first() ? 'conflict' : 'not_found'
    },

    async revokeMandate(childId: string) {
      return Boolean(await query(`
        UPDATE mandates SET revoked_at = unixepoch()
        WHERE id = (${activeChild})
        RETURNING id
      `).bind(...actor, childId).first())
    },

    async issueHandover(childId: string, input: DelegatedMandateHandover) {
      const id = crypto.randomUUID()
      const token = opaqueToken()
      const tokenHash = await hashToken(token)
      const expected = Date.parse(input.expectedExpiresAt) / 1000
      const issued = await query(`
        INSERT INTO invitations(
          id, token_hash, email, workspace_id, event_id, division_id, role, parent_id,
          issued_at, expires_at, membership_expires_at, replaces_mandate_id
        )
        SELECT ?6, ?7, ?8, old.workspace_id, old.event_id, old.division_id, old.role, old.parent_id,
          unixepoch(), MIN(unixepoch() + 86400, old.expires_at), old.expires_at, old.id
        FROM active_mandates AS old JOIN identities AS holder ON holder.subject = old.subject
        WHERE old.id = (${activeChild}) AND old.expires_at = ?9 AND ?8 <> holder.email AND ?8 <> ?3
          AND NOT EXISTS (
            SELECT 1 FROM identities AS recipient JOIN active_mandates AS current ON current.subject = recipient.subject
            WHERE recipient.email = ?8 AND current.workspace_id = old.workspace_id
              AND current.event_id IS old.event_id AND current.division_id IS old.division_id AND current.role = old.role
          )
          AND NOT EXISTS (
            SELECT 1 FROM invitations AS i JOIN eligible_mandate_handovers AS h ON h.invitation_id = i.id
            WHERE i.replaces_mandate_id = old.id AND i.membership_expires_at = old.expires_at
              AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > unixepoch()
          )
        RETURNING expires_at, membership_expires_at
      `).bind(...actor, childId, id, tokenHash, input.email, expected).first<IssuedRow>()
      if (issued) return { outcome: 'issued', invitation: issuedInvitation(id, token, issued) } as const
      const allowed = await query(activeChild).bind(...actor, childId).first()
      return { outcome: allowed ? 'conflict' : 'not_found' } as const
    },
  }
}
