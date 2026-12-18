import type { ApprovalCreate, ApprovalDecision, ApprovalQuery, ApprovalsPage } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import type { AccessIdentity } from '../access/identity'

const limit = 20
const utc = (seconds: number) => new Date(seconds * 1000).toISOString()
const actorScope = `
  WITH actor AS (
    SELECT m.id FROM sessions AS s JOIN identities AS i ON i.subject = s.subject
    JOIN active_mandates AS m ON m.subject = i.subject
    WHERE s.id_hash = ?1 AND i.subject = ?2 AND i.email = ?3 AND m.id = ?4
      AND s.revoked_at IS NULL AND s.expires_at > unixepoch()
  )
`
const visible = `
  , visible AS (
    SELECT r.* FROM actor AS a JOIN approval_requests AS r ON r.requester_mandate_id = a.id
    UNION ALL
    SELECT r.* FROM actor AS a JOIN approval_requests AS r ON r.reviewer_mandate_id = a.id
    JOIN active_approval_routes AS route ON route.requester_id = r.requester_mandate_id AND route.reviewer_id = a.id
  )
`
type Entry = ApprovalsPage['entries'][number]
type Row = Omit<Entry, 'createdAt' | 'updatedAt' | 'reviewAvailable' | 'allowedActions'> & {
  created_at: number; updated_at: number; available: number
}

export function approvalsRepository(db: D1Database, identity: AccessIdentity, sessionHash: string, mandate: string) {
  const actor = [sessionHash, identity.subject, identity.email, mandate] as const
  const query = (sql: string) => db.prepare(actorScope + sql)

  async function isVisible(id: string) {
    return query(visible + 'SELECT 1 FROM visible WHERE id = ?5').bind(...actor, id).first()
  }

  return {
    async list(cursor: ApprovalQuery): Promise<ApprovalsPage | null> {
      const [permission, page] = await db.batch([
        query(`SELECT EXISTS(SELECT 1 FROM active_approval_routes WHERE requester_id = actor.id) AS can_submit FROM actor`).bind(...actor),
        query(visible + `
          SELECT r.id, r.source, r.title, r.description, r.status, r.version, r.decision_note AS decisionNote,
            r.requester_mandate_id AS requesterMandateId, requester.email AS requesterEmail, reviewer.email AS reviewerEmail,
            r.created_at, r.updated_at, (route.reviewer_id IS NOT NULL) AS available
          FROM visible AS r
          JOIN mandates AS rm ON rm.id = r.requester_mandate_id
          JOIN identities AS requester ON requester.subject = rm.subject
          JOIN mandates AS vm ON vm.id = r.reviewer_mandate_id
          JOIN identities AS reviewer ON reviewer.subject = vm.subject
          LEFT JOIN active_approval_routes AS route ON route.requester_id = rm.id AND route.reviewer_id = vm.id
          WHERE (?5 IS NULL OR (r.created_at, r.id) < (?5, ?6))
          ORDER BY r.created_at DESC, r.id DESC LIMIT ?7
        `).bind(...actor, cursor.beforeAt ? Date.parse(cursor.beforeAt) / 1000 : null, cursor.beforeId ?? null, limit + 1),
      ])
      if (!permission?.results.length || !page) return null
      const rows = page.results as unknown as Row[]
      const entries = rows.slice(0, limit).map(({ created_at, updated_at, available, ...row }): Entry => ({
        ...row, createdAt: utc(created_at), updatedAt: utc(updated_at), reviewAvailable: Boolean(available),
        allowedActions: row.status !== 'pending' ? [] : row.requesterMandateId === mandate ? ['withdraw'] : available ? ['approve', 'reject'] : [],
      }))
      const last = rows.length > limit ? entries.at(-1) : undefined
      return { canSubmit: Boolean((permission.results[0] as { can_submit: number }).can_submit), entries, next: last ? { at: last.createdAt, id: last.id } : null }
    },

    async create(input: ApprovalCreate) {
      const bindings = [...actor, input.id, input.title, input.description] as const
      const inserted = await query(`
        INSERT INTO approval_requests(id, requester_mandate_id, reviewer_mandate_id, title, description,
          updated_by_mandate_id, created_at, updated_at)
        SELECT ?5, a.id, route.reviewer_id, ?6, ?7, a.id, unixepoch(), unixepoch()
        FROM actor AS a JOIN active_approval_routes AS route ON route.requester_id = a.id
        ON CONFLICT(id) DO NOTHING RETURNING id
      `).bind(...bindings).first()
      if (inserted) return 'created'
      const replay = await query(`
        SELECT 1 FROM actor AS a JOIN approval_requests AS r ON r.requester_mandate_id = a.id
        WHERE r.id = ?5 AND r.title = ?6 AND r.description = ?7
      `).bind(...bindings).first()
      if (replay) return 'replayed'
      return await query('SELECT 1 FROM actor').bind(...actor).first() ? 'conflict' : 'not_found'
    },

    async decide(id: string, input: ApprovalDecision) {
      const nextStatus = input.action === 'approve' ? 'approved' : input.action === 'reject' ? 'rejected' : 'withdrawn'
      const updated = await query(`
        UPDATE approval_requests
        SET status = ?7, decision_note = ?8, version = version + 1, updated_by_mandate_id = ?4, updated_at = unixepoch()
        WHERE id = ?5 AND version = ?6 AND status = 'pending' AND EXISTS (
          SELECT 1 FROM actor AS a WHERE
            (?7 = 'withdrawn' AND a.id = requester_mandate_id)
            OR (?7 IN ('approved', 'rejected') AND a.id = reviewer_mandate_id AND EXISTS (
              SELECT 1 FROM active_approval_routes AS route
              WHERE route.requester_id = approval_requests.requester_mandate_id AND route.reviewer_id = a.id
            ))
        ) RETURNING id
      `).bind(...actor, id, input.version, nextStatus, input.note).first()
      if (updated) return 'updated'
      return await isVisible(id) ? 'conflict' : 'not_found'
    },
  }
}
