import type { D1Database } from '@cloudflare/workers-types'
import type { GoogleImportCandidate, GoogleImportQuery } from '@ayn/contracts'
import type { AccessIdentity } from '../access/identity'
import { workspaceAgendaActor } from '../agenda/repository'

export interface PullState {
  calendar_id: string
  epoch: number
  sync_token: string | null
  page_token: string | null
  refresh_sealed: string
}

export type StagedChange =
  | { id: string }
  | { id: string; etag: string; title: string; start: number; end: number }

const withGrant = workspaceAgendaActor + `, grant AS (
  SELECT g.* FROM google_calendar_connections AS g JOIN actor ON actor.subject = g.subject
  WHERE g.workspace_id = ?4 AND g.revoking = 0 AND g.calendar_id IS NOT NULL AND g.sync_generation IS NOT NULL
)`

const selectedPull = `google_calendar_pull AS p
  JOIN grant AS g ON g.subject = p.subject AND g.calendar_id = p.calendar_id AND g.sync_generation = p.generation`
const leased = `EXISTS (SELECT 1 FROM ${selectedPull} WHERE p.lease = ?5 AND p.lease_until > unixepoch())`
const current = `JOIN google_calendar_candidates AS c ON c.subject = p.subject AND c.epoch = p.epoch`
const managed = `EXISTS (SELECT 1 FROM agenda_google_sync AS s WHERE s.remote_id = item.value ->> '$.id'
  AND s.calendar_id = g.calendar_id AND s.google_subject = g.google_subject)`
const imported = `EXISTS (SELECT 1 FROM google_calendar_imports AS i WHERE i.event_id = item.value ->> '$.id'
  AND i.workspace_id = g.workspace_id AND i.google_subject = g.google_subject AND i.calendar_id = g.calendar_id)`

export function googleImportRepository(db: D1Database, identity: AccessIdentity, idHash: string, workspace: string) {
  const actor = [idHash, identity.subject, identity.email, workspace] as const
  const query = (sql: string) => db.prepare(withGrant + sql)
  return {
    async claim(lease: string) {
      return query(`
        INSERT INTO google_calendar_pull(subject, calendar_id, generation, lease, lease_until, next_at)
        SELECT g.subject, g.calendar_id, g.sync_generation, ?5, unixepoch() + 30, unixepoch() + 5
        FROM grant AS g WHERE g.api_retry_at <= unixepoch()
        ON CONFLICT(subject) DO UPDATE SET lease = excluded.lease, lease_until = excluded.lease_until, next_at = excluded.next_at
        WHERE google_calendar_pull.lease_until <= unixepoch() AND google_calendar_pull.next_at <= unixepoch()
          AND google_calendar_pull.calendar_id = excluded.calendar_id AND google_calendar_pull.generation = excluded.generation
        RETURNING calendar_id, epoch, sync_token, page_token, (SELECT refresh_sealed FROM grant) AS refresh_sealed
      `).bind(...actor, lease).first<PullState>()
    },

    async wait() {
      return query(`
        SELECT MAX(g.api_retry_at, COALESCE(p.next_at, 0), COALESCE(p.lease_until, 0)) - unixepoch() AS seconds
        FROM grant AS g LEFT JOIN google_calendar_pull AS p ON p.subject = g.subject
      `).bind(...actor).first<{ seconds: number }>()
    },

    async stage(lease: string, epoch: number, changes: StagedChange[], nextPage: string | null, nextSync: string | null) {
      const changesJson = JSON.stringify(changes)
      const staging = changes.length ? [
        query(`
          DELETE FROM google_calendar_candidates WHERE subject = ?2 AND ${leased}
            AND event_id IN (
              SELECT item.value ->> '$.id' FROM json_each(?6) AS item CROSS JOIN grant AS g
              WHERE item.value ->> '$.etag' IS NULL OR ${managed} OR ${imported}
            )
        `).bind(...actor, lease, changesJson),
        query(`
          INSERT INTO google_calendar_candidates(subject, event_id, etag, title, starts_at, ends_at, epoch)
          SELECT p.subject, item.value ->> '$.id', item.value ->> '$.etag', item.value ->> '$.title',
            item.value ->> '$.start', item.value ->> '$.end', p.epoch
          FROM ${selectedPull} CROSS JOIN json_each(?6) AS item
          WHERE p.lease = ?5 AND p.lease_until > unixepoch() AND item.value ->> '$.etag' IS NOT NULL
            AND NOT ${managed} AND NOT ${imported}
          ON CONFLICT(subject, event_id) DO UPDATE SET etag = excluded.etag, title = excluded.title,
            starts_at = excluded.starts_at, ends_at = excluded.ends_at, epoch = excluded.epoch
          WHERE google_calendar_candidates.etag <> excluded.etag OR google_calendar_candidates.epoch <> excluded.epoch
        `).bind(...actor, lease, changesJson),
      ] : []
      const prune = epoch > 1 ? [
        query(`
          DELETE FROM google_calendar_candidates WHERE subject = ?2 AND ${leased} AND event_id IN (
            SELECT event_id FROM google_calendar_candidates
            WHERE subject = ?2 AND epoch < (SELECT epoch FROM google_calendar_pull WHERE subject = ?2)
            ORDER BY epoch LIMIT 40
          )
        `).bind(...actor, lease),
      ] : []
      const result = await db.batch([...staging, ...prune,
        query(`
          UPDATE google_calendar_pull SET page_token = ?6, sync_token = COALESCE(?7, sync_token),
            lease = NULL, lease_until = 0, next_at = unixepoch() + CASE WHEN ?6 IS NULL THEN 60 ELSE 5 END
          WHERE subject = ?2 AND ${leased}
        `).bind(...actor, lease, nextPage, nextSync),
      ])
      return result.at(-1)?.meta.changes === 1
    },

    async reset(lease: string) {
      const result = await query(`
        UPDATE google_calendar_pull SET epoch = epoch + 1, page_token = NULL, sync_token = NULL,
          lease = NULL, lease_until = 0, next_at = unixepoch() + 5
        WHERE subject = ?2 AND ${leased}
      `).bind(...actor, lease).run()
      return result.meta.changes === 1
    },

    async release(lease: string, delay: number) {
      await db.prepare(`
        UPDATE google_calendar_pull SET lease = NULL, lease_until = 0, next_at = unixepoch() + ?
        WHERE subject = ? AND lease = ?
      `).bind(delay, identity.subject, lease).run()
    },

    async applyCooldown(lease: string, delay: number) {
      await query(`
        UPDATE google_calendar_connections SET api_retry_at = MAX(api_retry_at, unixepoch() + ?6)
        WHERE subject = ?2 AND ${leased}
      `).bind(...actor, lease, delay).run()
    },

    async list(input: GoogleImportQuery) {
      const [selection, entries] = await db.batch([
        query(`
          SELECT p.page_token FROM grant AS g LEFT JOIN google_calendar_pull AS p ON p.subject = g.subject
        `).bind(...actor),
        query(`
          SELECT c.event_id, c.etag, c.title, c.starts_at, c.ends_at FROM ${selectedPull} ${current}
          WHERE c.ends_at > unixepoch() * 1000 AND (?5 IS NULL OR (c.starts_at, c.event_id) > (?5, ?6))
          ORDER BY c.starts_at, c.event_id LIMIT 21
        `).bind(...actor, input.afterStart ? Date.parse(input.afterStart) : null, input.afterId ?? null),
      ])
      if (!selection?.results.length || !entries) return null
      const rows = entries.results as { event_id: string; etag: string; title: string; starts_at: number; ends_at: number }[]
      const page: GoogleImportCandidate[] = rows.slice(0, 20).map((row) => ({
        id: row.event_id, etag: row.etag, title: row.title,
        startsAt: new Date(row.starts_at).toISOString(), endsAt: new Date(row.ends_at).toISOString(),
      }))
      const last = rows.length > 20 ? page.at(-1) : undefined
      return {
        entries: page, next: last ? { start: last.startsAt, id: last.id } : null,
        moreFromGoogle: Boolean((selection.results[0] as { page_token: string | null } | undefined)?.page_token),
      }
    },

    async importEvent(id: string, etag: string, agendaId: string) {
      const imported = await query(`
        INSERT INTO google_calendar_imports(workspace_id, google_subject, calendar_id, event_id, agenda_id, imported_by, imported_at)
        SELECT ?4, g.google_subject, g.calendar_id, c.event_id, ?7, g.subject, unixepoch()
        FROM ${selectedPull} ${current}
        WHERE c.event_id = ?5 AND c.etag = ?6 AND c.ends_at > unixepoch() * 1000
          AND NOT EXISTS (SELECT 1 FROM agenda_google_sync AS s
            WHERE s.remote_id = c.event_id AND s.calendar_id = g.calendar_id AND s.google_subject = g.google_subject)
        ON CONFLICT(workspace_id, google_subject, calendar_id, event_id) DO NOTHING
        RETURNING agenda_id
      `).bind(...actor, id, etag, agendaId).first<{ agenda_id: string }>()
      if (imported) return { agendaId: imported.agenda_id, created: true }

      const existing = await query(`
        SELECT i.agenda_id FROM grant AS g JOIN google_calendar_imports AS i
          ON i.workspace_id = g.workspace_id AND i.google_subject = g.google_subject AND i.calendar_id = g.calendar_id
        WHERE i.event_id = ?5
      `).bind(...actor, id).first<{ agenda_id: string }>()
      return existing ? { agendaId: existing.agenda_id, created: false } : null
    },
  }
}
