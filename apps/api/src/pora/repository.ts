import type { PoraEventCreate, PoraEventsPage, PoraEventsQuery, PoraEventUpdate, PoraProgramCreate, PoraProgramsPage, PoraProgramUpdate } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import type { AccessIdentity } from '../access/identity'
import { poraActorScope, poraEventScope } from './scope'

const limit = 20
type ProgramEntry = PoraProgramsPage['entries'][number]
type EventEntry = PoraEventsPage['entries'][number]
type EventRow = Omit<EventEntry, 'startsAt' | 'endsAt' | 'locationId'> & { starts_at_ms: number; ends_at_ms: number; synthetic_location_id: EventEntry['locationId'] }
const transition = (table: 'pora_programs' | 'pora_events', status: string) => `
  ${table}.status IN ('planned','active')
  AND (${status} = ${table}.status OR ${status} = 'cancelled'
    OR (${table}.status = 'planned' AND ${status} = 'active')
    OR (${table}.status = 'active' AND ${status} = 'completed'))
`

export function poraRepository(db: D1Database, identity: AccessIdentity, sessionHash: string, mandate: string) {
  const actor = [sessionHash, identity.subject, identity.email, mandate] as const
  const query = (sql: string) => db.prepare(poraActorScope + sql)
  const manager = () => query('SELECT 1 FROM actor WHERE can_manage = 1').bind(...actor).first()
  const programVisible = (id: string) => query(`
    SELECT 1 FROM actor AS a JOIN pora_programs AS p ON p.workspace_id = a.workspace_id
    WHERE a.can_manage = 1 AND p.id = ?5
  `).bind(...actor, id).first()
  const eventVisibleForManager = (id: string) => query(`
    SELECT 1 FROM actor AS a JOIN pora_events AS e ON e.workspace_id = a.workspace_id
    WHERE a.can_manage = 1 AND e.id = ?5
  `).bind(...actor, id).first()

  return {
    async programs(after?: string): Promise<PoraProgramsPage | null> {
      const [permission, page] = await db.batch([
        query('SELECT 1 FROM actor WHERE can_manage = 1').bind(...actor),
        query(`
          SELECT p.id, p.name, p.description, p.status, p.version, (
            SELECT COUNT(*) FROM pora_events AS e JOIN pora_event_reports AS r
              ON r.workspace_id=e.workspace_id AND r.event_id=e.id AND r.status='final'
            WHERE e.workspace_id=p.workspace_id AND e.program_id=p.id
          ) AS finalReports
          FROM actor AS a JOIN pora_programs AS p ON p.workspace_id = a.workspace_id
          WHERE a.can_manage = 1 AND (?5 IS NULL OR p.id > ?5)
          ORDER BY p.id LIMIT ?6
        `).bind(...actor, after ?? null, limit + 1),
      ])
      if (!permission?.results.length || !page) return null
      const rows = page.results as unknown as ProgramEntry[]
      const entries = rows.slice(0, limit)
      return { entries, next: rows.length > limit ? entries.at(-1)!.id : null }
    },

    async events(input: PoraEventsQuery): Promise<PoraEventsPage | null> {
      const [permission, page] = await db.batch([
        query('SELECT can_manage FROM actor').bind(...actor),
        query(`
          SELECT e.id, e.program_id AS programId, p.name AS programName, p.status AS programStatus, e.name, e.description, e.venue,
            e.starts_at_ms, e.ends_at_ms, e.status, e.version, e.synthetic_location_id
          FROM actor AS a JOIN pora_events AS e ON ${poraEventScope}
          JOIN pora_programs AS p ON p.workspace_id = e.workspace_id AND p.id = e.program_id
          WHERE (?5 IS NULL OR e.id > ?5) AND (?6 IS NULL OR e.program_id = ?6)
          ORDER BY e.id LIMIT ?7
        `).bind(...actor, input.after ?? null, input.programId ?? null, limit + 1),
      ])
      if (!permission?.results.length || !page) return null
      const rows = page.results as unknown as EventRow[]
      const entries = rows.slice(0, limit).map(({ starts_at_ms, ends_at_ms, synthetic_location_id, ...entry }) => ({
        ...entry, startsAt: new Date(starts_at_ms).toISOString(), endsAt: new Date(ends_at_ms).toISOString(),
        ...(synthetic_location_id ? { locationId: synthetic_location_id } : {}),
      }))
      return { canManage: Boolean((permission.results[0] as { can_manage: number }).can_manage),
        entries, next: rows.length > limit ? entries.at(-1)!.id : null }
    },

    async createProgram(input: PoraProgramCreate) {
      const args = [...actor, input.id, input.name, input.description] as const
      const result = await query(`
        INSERT INTO pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
        SELECT a.workspace_id,?5,?6,?7,a.id,a.id,unixepoch(),unixepoch() FROM actor AS a WHERE a.can_manage = 1
        ON CONFLICT(workspace_id,id) DO NOTHING RETURNING id
      `).bind(...args).first()
      if (result) return 'created'
      const replay = await query(`
        SELECT 1 FROM actor AS a JOIN pora_programs AS p ON p.workspace_id = a.workspace_id
        WHERE a.can_manage = 1 AND p.id = ?5 AND p.name = ?6 AND p.description = ?7
          AND p.created_by_mandate_id = a.id AND p.version = 1
      `).bind(...args).first()
      return replay ? 'replayed' : await manager() ? 'conflict' : 'not_found'
    },

    async updateProgram(id: string, input: PoraProgramUpdate) {
      const result = await query(`
        UPDATE pora_programs SET name = ?7, description = ?8, status = ?9, version = version + 1,
          updated_by_mandate_id = ?4, updated_at = unixepoch()
        WHERE id = ?5 AND version = ?6 AND ${transition('pora_programs', '?9')}
          AND EXISTS (SELECT 1 FROM actor AS a WHERE a.can_manage = 1 AND a.workspace_id = pora_programs.workspace_id)
          AND (?9 NOT IN ('completed','cancelled') OR NOT EXISTS (
            SELECT 1 FROM pora_events AS e WHERE e.workspace_id = pora_programs.workspace_id
              AND e.program_id = pora_programs.id AND e.status IN ('planned','active')
          )) RETURNING id
      `).bind(...actor, id, input.version, input.name, input.description, input.status).first()
      return result ? 'updated' : await programVisible(id) ? 'conflict' : 'not_found'
    },

    async createEvent(input: PoraEventCreate) {
      const args = [...actor,input.id,input.programId,input.name,input.description,input.venue,Date.parse(input.startsAt),Date.parse(input.endsAt),input.locationId ?? null] as const
      const result = await query(`
        INSERT INTO pora_events(workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,
          created_by_mandate_id,updated_by_mandate_id,created_at,updated_at,synthetic_location_id)
        SELECT a.workspace_id,?5,p.id,?7,?8,?9,?10,?11,a.id,a.id,unixepoch(),unixepoch(),?12
        FROM actor AS a JOIN pora_programs AS p ON p.workspace_id = a.workspace_id AND p.id = ?6
        WHERE a.can_manage = 1 AND p.status IN ('planned','active')
          AND NOT EXISTS (SELECT 1 FROM access_events AS e WHERE e.workspace_id = a.workspace_id AND e.id = ?5)
        RETURNING id
      `).bind(...args).first()
      if (result) return 'created'
      const replay = await query(`
        SELECT 1 FROM actor AS a JOIN pora_events AS e ON e.workspace_id = a.workspace_id
        WHERE a.can_manage = 1 AND e.id = ?5 AND e.program_id = ?6 AND e.name = ?7 AND e.description = ?8 AND e.venue = ?9
          AND e.starts_at_ms = ?10 AND e.ends_at_ms = ?11 AND e.created_by_mandate_id = a.id AND e.version = 1
          AND e.synthetic_location_id IS ?12
      `).bind(...args).first()
      return replay ? 'replayed' : await programVisible(input.programId) ? 'conflict' : 'not_found'
    },

    async updateEvent(id: string, input: PoraEventUpdate) {
      const result = await query(`
        UPDATE pora_events SET name = ?7, description = ?8, venue = ?9, starts_at_ms = ?10, ends_at_ms = ?11,
          status = ?12, version = version + 1, updated_by_mandate_id = ?4, updated_at = unixepoch(),
          synthetic_location_id = CASE WHEN ?13 = 1 THEN ?14 ELSE synthetic_location_id END
        WHERE id = ?5 AND version = ?6 AND ${transition('pora_events','?12')}
          AND EXISTS (SELECT 1 FROM actor AS a WHERE a.can_manage = 1 AND a.workspace_id = pora_events.workspace_id)
          AND EXISTS (SELECT 1 FROM pora_programs AS p WHERE p.workspace_id = pora_events.workspace_id
            AND p.id = pora_events.program_id AND p.status IN ('planned','active'))
        RETURNING id
      `).bind(...actor,id,input.version,input.name,input.description,input.venue,Date.parse(input.startsAt),Date.parse(input.endsAt),input.status,
        Number(input.locationId !== undefined),input.locationId ?? null).first()
      return result ? 'updated' : await eventVisibleForManager(id) ? 'conflict' : 'not_found'
    },
  }
}
