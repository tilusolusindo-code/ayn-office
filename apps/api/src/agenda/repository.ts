import type { D1Database } from '@cloudflare/workers-types'
import type { AgendaCreate, AgendaEntry, AgendaRange, AgendaUpdate, BriefingRange } from '@ayn/contracts'
import type { AccessIdentity } from '../access/identity'

const pageSize = 30

// Every query resolves the current session and workspace role inside the same D1 statement.
export const workspaceAgendaActor = `
  WITH actor AS (
    SELECT i.subject, MAX(m.role = 'owner') AS principal
    FROM sessions AS s
    JOIN identities AS i ON i.subject = s.subject
    JOIN active_mandates AS m ON m.subject = i.subject
    WHERE s.id_hash = ?1 AND i.subject = ?2 AND i.email = ?3 AND m.workspace_id = ?4
      AND s.revoked_at IS NULL AND s.expires_at > unixepoch()
      AND m.event_id IS NULL AND m.division_id IS NULL AND m.role IN ('owner', 'assistant')
    GROUP BY i.subject
  )
`

const visible = "(a.visibility = 'office' OR (actor.principal AND a.owner_subject = actor.subject))"
const conflict = `a.status = 'scheduled' AND EXISTS (
  SELECT 1 FROM agenda_entries AS other
  WHERE other.workspace_id = a.workspace_id AND other.id <> a.id AND other.status = 'scheduled'
    AND other.starts_at < a.ends_at AND other.ends_at > a.starts_at
    AND (other.visibility = 'office' OR (actor.principal AND other.owner_subject = actor.subject))
)`

export interface AgendaRow {
  id: string
  owner_subject: string
  title: string
  location: string
  synthetic_location_id?: AgendaEntry['locationId']
  notes: string
  starts_at: number
  ends_at: number
  visibility: AgendaEntry['visibility']
  status: AgendaEntry['status']
  version: number
  has_conflict: number | boolean
}

export function toEntry(row: AgendaRow): AgendaEntry {
  return {
    id: row.id,
    title: row.title,
    location: row.location,
    ...(row.synthetic_location_id ? {locationId: row.synthetic_location_id} : {}),
    notes: row.notes,
    startsAt: new Date(row.starts_at).toISOString(),
    endsAt: new Date(row.ends_at).toISOString(),
    visibility: row.visibility,
    status: row.status,
    version: row.version,
    hasConflict: Boolean(row.has_conflict),
  }
}

export function agendaRepository(db: D1Database, identity: AccessIdentity, idHash: string, workspace: string) {
  const actor = [idHash, identity.subject, identity.email, workspace] as const
  const prepare = (sql: string) => db.prepare(workspaceAgendaActor + sql)

  function find(id: string) {
    return prepare(`
      SELECT a.*, ${conflict} AS has_conflict
      FROM actor JOIN agenda_entries AS a ON a.workspace_id = ?4
      WHERE a.id = ?5 AND ${visible}
    `).bind(...actor, id).first<AgendaRow>()
  }

  return {
    async list(range: AgendaRange) {
      const [permission, list] = await db.batch<AgendaRow>([
        prepare('SELECT 1 AS allowed FROM actor').bind(...actor),
        prepare(`
          SELECT a.*, ${conflict} AS has_conflict
          FROM actor JOIN agenda_entries AS a ON a.workspace_id = ?4
          WHERE ${visible} AND a.starts_at < ?6 AND a.ends_at > ?5
            AND (?7 IS NULL OR (a.starts_at, a.id) > (?7, ?8))
          ORDER BY a.starts_at, a.id LIMIT ?9
        `).bind(
          ...actor, Date.parse(range.from), Date.parse(range.to),
          range.afterStart ? Date.parse(range.afterStart) : null, range.afterId ?? null, pageSize + 1,
        ),
      ])
      if (!permission?.results.length || !list) return null
      const entries = list.results.slice(0, pageSize).map(toEntry)
      const last = list.results.length > pageSize ? entries.at(-1) : undefined
      return { entries, next: last ? { start: last.startsAt, id: last.id } : null }
    },

    async briefing(range: BriefingRange) {
      const eligible = `
        FROM actor JOIN agenda_entries AS a ON a.workspace_id = ?4
        WHERE ${visible} AND a.starts_at < ?6 AND a.ends_at > ?5
      `
      const params = [...actor, Date.parse(range.from), Date.parse(range.to)] as const
      const [summary, upcoming] = await db.batch([
        prepare(`
          SELECT (SELECT COUNT(*) FROM actor) AS allowed,
            COUNT(*) FILTER (WHERE a.status = 'scheduled') AS scheduled,
            COUNT(*) FILTER (WHERE a.status = 'cancelled') AS cancelled,
            COUNT(*) FILTER (WHERE ${conflict}) AS conflicts
          ${eligible}
        `).bind(...params),
        prepare(`
          SELECT a.*, ${conflict} AS has_conflict ${eligible}
            AND a.status = 'scheduled' AND a.ends_at > unixepoch() * 1000
          ORDER BY a.starts_at, a.id LIMIT 5
        `).bind(...params),
      ])
      const counts = summary?.results[0] as { allowed: number; scheduled: number; cancelled: number; conflicts: number } | undefined
      if (!counts?.allowed || !upcoming) return null
      const { scheduled, cancelled, conflicts } = counts
      return {
        scheduled, cancelled, conflicts,
        upcoming: (upcoming.results as unknown as AgendaRow[]).map((row) => {
          const { id, title, startsAt, endsAt, hasConflict } = toEntry(row)
          return { id, title, startsAt, endsAt, hasConflict }
        }),
      }
    },

    async get(id: string) {
      const row = await find(id)
      return row ? toEntry(row) : null
    },

    async create(input: AgendaCreate) {
      const created = await prepare(`
        INSERT INTO agenda_entries(
          workspace_id, id, owner_subject, visibility, title, location, notes,
          starts_at, ends_at, status, version, created_at, updated_at, updated_by, synthetic_location_id
        )
        SELECT ?4, ?5, actor.subject, ?6, ?7, ?8, ?9, ?10, ?11, 'scheduled', 1,
          unixepoch(), unixepoch(), actor.subject, ?12
        FROM actor WHERE ?6 = 'office' OR actor.principal
        ON CONFLICT(workspace_id, id) DO NOTHING
        RETURNING id, version
      `).bind(
        ...actor, input.id, input.visibility, input.title, input.location, input.notes,
        Date.parse(input.startsAt), Date.parse(input.endsAt), input.locationId ?? null,
      ).first<{ id: string; version: number }>()
      if (created) return { status: 'created' as const, ...created }

      const existing = await find(input.id)
      if (existing?.owner_subject !== identity.subject) return { status: 'hidden' as const }
      const current = toEntry(existing)
      if (current.version === 1 && current.visibility === input.visibility && current.title === input.title
        && current.location === input.location && (current.locationId ?? null) === (input.locationId ?? null) && current.notes === input.notes
        && current.startsAt === input.startsAt && current.endsAt === input.endsAt) {
        return { status: 'replayed' as const, id: current.id, version: current.version }
      }
      return { status: 'conflict' as const }
    },

    async update(id: string, change: AgendaUpdate | { version: number }) {
      const editing = 'title' in change
      const assignments = editing
        ? `title = ?7, location = ?8, notes = ?9, starts_at = ?10, ends_at = ?11,
          synthetic_location_id = CASE WHEN ?12 = 1 THEN ?13
            WHEN a.location <> ?8 THEN NULL ELSE a.synthetic_location_id END`
        : "status = 'cancelled'"
      const fields = editing
        ? [change.title, change.location, change.notes, Date.parse(change.startsAt), Date.parse(change.endsAt),
          Number(change.locationId !== undefined), change.locationId ?? null]
        : []
      const updated = await prepare(`
        UPDATE agenda_entries AS a SET ${assignments}, version = version + 1,
          updated_at = unixepoch(), updated_by = (SELECT subject FROM actor)
        WHERE a.workspace_id = ?4 AND a.id = ?5 AND a.version = ?6 AND a.status = 'scheduled'
          AND EXISTS (SELECT 1 FROM actor WHERE ${visible})
        RETURNING id, version
      `).bind(...actor, id, change.version, ...fields).first<{ id: string; version: number }>()
      if (updated) return { status: 'updated' as const, ...updated }

      const existing = await find(id)
      if (!existing) return { status: 'hidden' as const }
      if (!editing && existing.status === 'cancelled' && existing.version === change.version + 1) {
        return { status: 'updated' as const, id, version: existing.version }
      }
      return { status: 'conflict' as const }
    },
  }
}
