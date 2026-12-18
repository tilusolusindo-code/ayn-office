import type { CommitteeDivisionCreate, CommitteeDivisionUpdate, CommitteeDivisionsPage, CommitteeHistoryPage, CommitteeMembersPage, CommitteeMembersQuery } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import type { AccessIdentity } from '../access/identity'
import { poraActorScope, poraEventScope } from './scope'

const pageSize = 20
const committeeScope = poraActorScope + `, committee AS (
  SELECT e.workspace_id, e.id AS event_id, a.id AS actor_id, a.role, a.division_id,
    (a.can_manage = 1 OR a.role = 'event_lead') AS can_manage,
    (e.status IN ('planned','active') AND p.status IN ('planned','active')) AS is_open
  FROM actor AS a JOIN pora_events AS e ON ${poraEventScope}
  JOIN pora_programs AS p ON p.workspace_id = e.workspace_id AND p.id = e.program_id
  WHERE e.id = ?5
)`
const divisionJoin = 'd.workspace_id = c.workspace_id AND d.event_id = c.event_id'
const divisionVersion = `COALESCE((SELECT MAX(h.version) FROM pora_division_audit AS h
  WHERE h.workspace_id = d.workspace_id AND h.event_id = d.event_id AND h.division_id = d.id), 1)`
const invitationRole = `(SELECT child_role FROM access_delegation_rules AS r
  WHERE r.parent_role = committee.role AND r.scope_kind <> 'workspace')`

type Division = CommitteeDivisionsPage['entries'][number]
type Member = CommitteeMembersPage['entries'][number]
type MemberRow = Omit<Member, 'expiresAt'> & { expires_at: number }
const utc = (seconds: number) => new Date(seconds * 1000).toISOString()

export function committeeRepository(db: D1Database, identity: AccessIdentity, sessionHash: string, mandate: string) {
  const actor = [sessionHash, identity.subject, identity.email, mandate] as const
  const query = (sql: string) => db.prepare(committeeScope + sql)
  const eventVisible = (id: string) => query('SELECT 1 FROM committee').bind(...actor, id)
  const manageEvent = (event: string) => query('SELECT 1 FROM committee WHERE can_manage = 1').bind(...actor, event).first()

  return {
    async invitationRole(event: string) {
      const row = await query('SELECT ' + invitationRole + ' AS role FROM committee').bind(...actor, event)
        .first<{ role: CommitteeDivisionsPage['invitationRole'] }>()
      return row?.role ?? null
    },

    async divisions(event: string, after?: string): Promise<CommitteeDivisionsPage | null> {
      const [permission, result] = await db.batch([
        query('SELECT can_manage AND is_open AS can_edit, CASE WHEN is_open = 1 THEN ' + invitationRole + ' END AS invite_role FROM committee').bind(...actor, event),
        query(`
          SELECT d.id, d.name, ${divisionVersion} AS version FROM committee AS c
          JOIN access_divisions AS d ON ${divisionJoin}
          WHERE (c.division_id IS NULL OR d.id = c.division_id) AND (?6 IS NULL OR d.id > ?6)
          ORDER BY d.id LIMIT ?7
        `).bind(...actor, event, after ?? null, pageSize + 1),
      ])
      if (!permission?.results.length || !result) return null
      const rows = result.results as unknown as Division[]
      const entries = rows.slice(0, pageSize)
      const capabilities = permission.results[0] as { can_edit: number; invite_role: CommitteeDivisionsPage['invitationRole'] }
      return { canManage: Boolean(capabilities.can_edit), invitationRole: capabilities.invite_role,
        entries, next: rows.length > pageSize ? entries.at(-1)!.id : null }
    },

    async createDivision(event: string, input: CommitteeDivisionCreate) {
      const args = [...actor, event, input.id, input.name] as const
      const inserted = await query(`
        INSERT INTO pora_division_audit(workspace_id,event_id,division_id,version,actor_mandate_id,previous_name,name,occurred_at)
        SELECT c.workspace_id,c.event_id,?6,1,c.actor_id,NULL,?7,unixepoch() FROM committee AS c
        WHERE c.can_manage = 1 AND c.is_open = 1 AND NOT EXISTS (
          SELECT 1 FROM access_divisions AS d WHERE ${divisionJoin} AND d.id = ?6
        ) RETURNING division_id
      `).bind(...args).first()
      if (inserted) return 'created'
      const replay = await query(`
        SELECT 1 FROM committee AS c JOIN access_divisions AS d ON ${divisionJoin}
        JOIN pora_division_audit AS h ON h.workspace_id = d.workspace_id AND h.event_id = d.event_id AND h.division_id = d.id
        WHERE c.can_manage = 1 AND c.is_open = 1 AND d.id = ?6 AND d.name = ?7
          AND h.version = 1 AND h.actor_mandate_id = c.actor_id AND h.name = ?7 AND ${divisionVersion} = 1
      `).bind(...args).first()
      return replay ? 'replayed' : await manageEvent(event) ? 'conflict' : 'not_found'
    },

    async updateDivision(event: string, id: string, input: CommitteeDivisionUpdate) {
      const updated = await query(`
        INSERT INTO pora_division_audit(workspace_id,event_id,division_id,version,actor_mandate_id,previous_name,name,occurred_at)
        SELECT c.workspace_id,c.event_id,d.id,?7 + 1,c.actor_id,d.name,?8,unixepoch()
        FROM committee AS c JOIN access_divisions AS d ON ${divisionJoin}
        WHERE c.can_manage = 1 AND c.is_open = 1 AND d.id = ?6 AND d.name <> ?8 AND ${divisionVersion} = ?7
        RETURNING division_id
      `).bind(...actor, event, id, input.version, input.name).first()
      if (updated) return 'updated'
      const visible = await query(`SELECT 1 FROM committee AS c JOIN access_divisions AS d ON ${divisionJoin}
        WHERE c.can_manage = 1 AND d.id = ?6`).bind(...actor, event, id).first()
      return visible ? 'conflict' : 'not_found'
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
        ...member, expiresAt: utc(expires_at),
      }))
      return { entries, next: rows.length > pageSize ? entries.at(-1)!.mandateId : null }
    },

    async history(event: string, after?: string): Promise<CommitteeHistoryPage | null> {
      const [permission, result] = await db.batch([
        query("SELECT 1 FROM committee WHERE role IN ('owner','assistant') AND is_open = 0").bind(...actor, event),
        query(`
          SELECT m.id AS mandateId, i.email, m.role, d.name AS divisionName, m.starts_at, m.expires_at, m.revoked_at
          FROM committee AS c JOIN mandates AS m ON m.workspace_id = c.workspace_id AND m.event_id = c.event_id
          JOIN identities AS i ON i.subject = m.subject
          LEFT JOIN access_divisions AS d ON d.workspace_id = m.workspace_id AND d.event_id = m.event_id AND d.id = m.division_id
          WHERE c.role IN ('owner','assistant') AND c.is_open = 0 AND (?6 IS NULL OR m.id > ?6)
          ORDER BY m.id LIMIT ?7
        `).bind(...actor, event, after ?? null, pageSize + 1),
      ])
      if (!permission?.results.length || !result) return null
      const rows = result.results as unknown as (MemberRow & { starts_at: number; revoked_at: number | null })[]
      const entries = rows.slice(0, pageSize).map(({ starts_at, expires_at, revoked_at, ...member }) => ({
        ...member, startsAt: utc(starts_at), expiresAt: utc(expires_at), revokedAt: revoked_at === null ? null : utc(revoked_at),
      }))
      return { entries, next: rows.length > pageSize ? entries.at(-1)!.mandateId : null }
    },
  }
}
