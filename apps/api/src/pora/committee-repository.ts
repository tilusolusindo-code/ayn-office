import type { CommitteeDivisionsPage, CommitteeMembersPage, CommitteeMembersQuery } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import type { AccessIdentity } from '../access/identity'
import { poraActorScope, poraEventScope } from './scope'

const pageSize = 20
const committeeScope = poraActorScope + `, committee AS (
  SELECT e.workspace_id, e.id AS event_id, a.id AS actor_id, a.role, a.division_id
  FROM actor AS a JOIN pora_events AS e ON ${poraEventScope}
  WHERE e.id = ?5
)`

type Division = CommitteeDivisionsPage['entries'][number]
type Member = CommitteeMembersPage['entries'][number]
type MemberRow = Omit<Member, 'expiresAt'> & { expires_at: number }

export function committeeRepository(db: D1Database, identity: AccessIdentity, sessionHash: string, mandate: string) {
  const actor = [sessionHash, identity.subject, identity.email, mandate] as const
  const query = (sql: string) => db.prepare(committeeScope + sql)
  const eventVisible = (id: string) => query('SELECT 1 FROM committee').bind(...actor, id)

  return {
    async divisions(event: string, after?: string): Promise<CommitteeDivisionsPage | null> {
      const [permission, result] = await db.batch([
        eventVisible(event),
        query(`
          SELECT d.id, d.name FROM committee AS c
          JOIN access_divisions AS d ON d.workspace_id = c.workspace_id AND d.event_id = c.event_id
          WHERE (c.division_id IS NULL OR d.id = c.division_id) AND (?6 IS NULL OR d.id > ?6)
          ORDER BY d.id LIMIT ?7
        `).bind(...actor, event, after ?? null, pageSize + 1),
      ])
      if (!permission?.results.length || !result) return null
      const rows = result.results as unknown as Division[]
      const entries = rows.slice(0, pageSize)
      return { entries, next: rows.length > pageSize ? entries.at(-1)!.id : null }
    },

    async members(event: string, input: CommitteeMembersQuery): Promise<CommitteeMembersPage | null> {
      const [permission, result] = await db.batch([
        eventVisible(event),
        query(`
          SELECT m.id AS mandateId, i.email, m.role, d.name AS divisionName, m.expires_at
          FROM committee AS c
          JOIN active_mandates AS m ON m.workspace_id = c.workspace_id AND m.event_id = c.event_id
          JOIN identities AS i ON i.subject = m.subject
          LEFT JOIN access_divisions AS d ON d.workspace_id = m.workspace_id AND d.event_id = m.event_id AND d.id = m.division_id
          WHERE (?6 IS NULL OR m.id > ?6) AND (?7 IS NULL OR m.division_id = ?7)
            AND (c.division_id IS NULL OR m.division_id = c.division_id)
            AND (c.role <> 'member' OR m.id = c.actor_id)
          ORDER BY m.id LIMIT ?8
        `).bind(...actor, event, input.after ?? null, input.divisionId ?? null, pageSize + 1),
      ])
      if (!permission?.results.length || !result) return null
      const rows = result.results as unknown as MemberRow[]
      const entries = rows.slice(0, pageSize).map(({ expires_at, ...member }) => ({
        ...member, expiresAt: new Date(expires_at * 1000).toISOString(),
      }))
      return { entries, next: rows.length > pageSize ? entries.at(-1)!.mandateId : null }
    },
  }
}
