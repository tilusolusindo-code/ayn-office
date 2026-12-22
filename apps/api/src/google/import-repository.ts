import type { D1Database } from '@cloudflare/workers-types'
import type { GoogleAgendaDecision, GoogleAgendaReview, GoogleImportCandidate, GoogleImportQuery } from '@ayn/contracts'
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
  | { id: string; change: 'hidden' }
  | { id: string; change: 'cancel'; revision: string }
  | {
    id: string; change: 'update'; revision: string; etag: string; title: string; start: number; end: number
    fingerprint: string; link: string | null; echo: boolean
  }

export type AllDaySourceChange =
  | { id: string; kind: 'hide' }
  | { id: string; kind: 'date'; etag: string; title: string; startDate: string; endDateExclusive: string }

const withGrant = workspaceAgendaActor + `, grant AS (
  SELECT g.* FROM google_calendar_connections AS g JOIN actor ON actor.subject = g.subject
  WHERE g.workspace_id = ?4 AND g.revoking = 0 AND g.calendar_id IS NOT NULL
    AND (?5 IS NULL OR g.calendar_id = ?5) AND g.sync_generation IS NOT NULL
)`

const selectedPull = `google_calendar_pull AS p
  JOIN grant AS g ON g.subject = p.subject AND g.calendar_id = p.calendar_id AND g.sync_generation = p.generation`
const leased = `EXISTS (SELECT 1 FROM ${selectedPull} WHERE p.lease = ?6 AND p.lease_until > unixepoch())`
const current = `JOIN google_calendar_candidates AS c ON c.subject = p.subject AND c.epoch = p.epoch`
const managed = `EXISTS (SELECT 1 FROM agenda_google_sync AS s WHERE s.remote_id = item.value ->> '$.id'
  AND s.calendar_id = g.calendar_id AND s.google_subject = g.google_subject)`
const imported = `EXISTS (SELECT 1 FROM google_calendar_imports AS i WHERE i.event_id = item.value ->> '$.id'
  AND i.workspace_id = g.workspace_id AND i.google_subject = g.google_subject AND i.calendar_id = g.calendar_id)`


// Reuse the same pulled page and lease. Mapped rows never enter the ordinary import list.
const reviewRows = `, observed AS (
  SELECT p.subject, p.epoch, a.workspace_id, a.id AS agenda_id, source.source,
    item.value ->> '$.revision' AS revision, item.value ->> '$.change' AS change,
    item.value ->> '$.title' AS title, item.value ->> '$.start' AS starts_at,
    item.value ->> '$.end' AS ends_at, item.value ->> '$.fingerprint' AS fingerprint,
    CASE
      WHEN a.status = 'cancelled' THEN 0
      WHEN item.value ->> '$.change' = 'cancel' THEN 1
      WHEN item.value ->> '$.change' <> 'update' THEN 0
      WHEN source.source = 'linked' THEN (
        item.value ->> '$.link' = source.event_id AND NOT COALESCE(item.value ->> '$.echo', 0)
        AND item.value ->> '$.fingerprint' IS NOT source.accepted_fingerprint
      )
      ELSE (
        item.value ->> '$.link' IS NULL AND item.value ->> '$.etag' IS NOT source.source_etag
        AND (item.value ->> '$.title' <> a.title OR item.value ->> '$.start' <> a.starts_at OR item.value ->> '$.end' <> a.ends_at)
      )
    END AS actionable,
    CASE
      WHEN item.value ->> '$.change' = 'hidden' THEN 1
      WHEN item.value ->> '$.change' = 'update' AND item.value ->> '$.link' IS NOT source.event_id THEN 1
      ELSE 0
    END AS unsupported
  FROM ${selectedPull} CROSS JOIN json_each(?7) AS item
  JOIN google_agenda_sources AS source ON source.workspace_id = g.workspace_id AND source.subject = g.subject
    AND source.google_subject = g.google_subject AND source.calendar_id = g.calendar_id
    AND source.event_id = item.value ->> '$.id' AND (source.generation IS NULL OR source.generation = p.generation)
  JOIN agenda_entries AS a ON a.workspace_id = source.workspace_id AND a.id = source.agenda_id AND a.visibility = 'office'
  WHERE p.lease = ?6 AND p.lease_until > unixepoch()
), outstanding AS (
  SELECT observed.* FROM observed WHERE actionable AND NOT EXISTS (
    SELECT 1 FROM google_agenda_decisions AS d
    WHERE d.workspace_id = observed.workspace_id AND d.agenda_id = observed.agenda_id AND d.revision = observed.revision
  )
)`

const reviewAccess = `FROM ${selectedPull}
  JOIN google_agenda_reviews AS r ON r.subject = p.subject AND r.workspace_id = g.workspace_id AND r.epoch = p.epoch
  JOIN agenda_entries AS a ON a.workspace_id = r.workspace_id AND a.id = r.agenda_id AND a.visibility = 'office'
  JOIN google_agenda_sources AS source ON source.agenda_id = a.id AND source.workspace_id = a.workspace_id
    AND source.subject = g.subject AND source.google_subject = g.google_subject AND source.calendar_id = g.calendar_id
    AND (source.generation IS NULL OR source.generation = p.generation)`

export function googleImportRepository(db: D1Database, identity: AccessIdentity, idHash: string, workspace: string, calendarPin?: string) {
  const actor = [idHash, identity.subject, identity.email, workspace,calendarPin??null] as const
  const query = (sql: string) => db.prepare(withGrant + sql)
  return {
    async claim(lease: string) {
      return query(`
        INSERT INTO google_calendar_pull(subject, calendar_id, generation, lease, lease_until, next_at)
        SELECT g.subject, g.calendar_id, g.sync_generation, ?6, unixepoch() + 30, unixepoch() + 5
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

    async stage(lease: string, epoch: number, changes: StagedChange[], nextPage: string | null, nextSync: string | null, dateChanges?: readonly AllDaySourceChange[]) {
      // D1 receives no durable date candidates; this is the shared pull interface.
      void dateChanges
      const changesJson = JSON.stringify(changes)
      const staging = changes.length ? [
        query(`
          DELETE FROM google_calendar_candidates WHERE subject = ?2 AND ${leased}
            AND event_id IN (
              SELECT item.value ->> '$.id' FROM json_each(?7) AS item CROSS JOIN grant AS g
              WHERE item.value ->> '$.change' <> 'update' OR item.value ->> '$.link' IS NOT NULL
                OR item.value ->> '$.end' <= unixepoch() * 1000 OR ${managed} OR ${imported}
            )
        `).bind(...actor, lease, changesJson),
        query(`
          INSERT INTO google_calendar_candidates(subject, event_id, etag, title, starts_at, ends_at, epoch)
          SELECT p.subject, item.value ->> '$.id', item.value ->> '$.etag', item.value ->> '$.title',
            item.value ->> '$.start', item.value ->> '$.end', p.epoch
          FROM ${selectedPull} CROSS JOIN json_each(?7) AS item
          WHERE p.lease = ?6 AND p.lease_until > unixepoch() AND item.value ->> '$.change' = 'update'
            AND item.value ->> '$.link' IS NULL AND item.value ->> '$.end' > unixepoch() * 1000
            AND NOT ${managed} AND NOT ${imported}
          ON CONFLICT(subject, event_id) DO UPDATE SET etag = excluded.etag, title = excluded.title,
            starts_at = excluded.starts_at, ends_at = excluded.ends_at, epoch = excluded.epoch
          WHERE google_calendar_candidates.etag <> excluded.etag OR google_calendar_candidates.epoch <> excluded.epoch
        `).bind(...actor, lease, changesJson),
      ] : []
      const review = changes.length ? [
        query(reviewRows + `
          DELETE FROM google_agenda_reviews AS r WHERE r.subject = ?2 AND r.workspace_id = ?4
            AND EXISTS (SELECT 1 FROM observed AS o WHERE o.agenda_id = r.agenda_id)
            AND NOT EXISTS (SELECT 1 FROM outstanding AS o WHERE o.agenda_id = r.agenda_id)
        `).bind(...actor, lease, changesJson),
        query(reviewRows + `
          INSERT INTO google_agenda_reviews(subject, workspace_id, agenda_id, revision, epoch, change, title, starts_at, ends_at, fingerprint)
          SELECT subject, workspace_id, agenda_id, revision, epoch, change, title, starts_at, ends_at, fingerprint FROM outstanding
          WHERE 1
          ON CONFLICT(subject, workspace_id, agenda_id) DO UPDATE SET
            revision = excluded.revision, epoch = excluded.epoch, change = excluded.change, title = excluded.title,
            starts_at = excluded.starts_at, ends_at = excluded.ends_at, fingerprint = excluded.fingerprint
          WHERE google_agenda_reviews.revision <> excluded.revision OR google_agenda_reviews.epoch <> excluded.epoch
        `).bind(...actor, lease, changesJson),
        query(reviewRows + `
          UPDATE agenda_google_sync AS s SET review_hold = (SELECT o.actionable OR o.unsupported
            FROM observed AS o WHERE o.source = 'linked' AND o.agenda_id = s.agenda_id)
          WHERE s.workspace_id = ?4 AND s.subject = ?2 AND EXISTS (
            SELECT 1 FROM observed AS o WHERE o.source = 'linked' AND o.agenda_id = s.agenda_id
              AND s.review_hold <> (o.actionable OR o.unsupported)
          )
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
        query(`
          DELETE FROM google_agenda_reviews WHERE subject = ?2 AND workspace_id = ?4 AND ${leased} AND agenda_id IN (
            SELECT agenda_id FROM google_agenda_reviews
            WHERE subject = ?2 AND workspace_id = ?4 AND epoch < (SELECT epoch FROM google_calendar_pull WHERE subject = ?2)
            ORDER BY epoch LIMIT 40
          )
        `).bind(...actor, lease),
      ] : []
      const result = await db.batch([...staging, ...review, ...prune,
        query(`
          UPDATE google_calendar_pull SET page_token = ?7, sync_token = COALESCE(?8, sync_token),
            lease = NULL, lease_until = 0, next_at = unixepoch() + CASE WHEN ?7 IS NULL THEN 60 ELSE 5 END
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
        UPDATE google_calendar_connections SET api_retry_at = MAX(api_retry_at, unixepoch() + ?7)
        WHERE subject = ?2 AND ${leased}
      `).bind(...actor, lease, delay).run()
    },

    async list(input: GoogleImportQuery) {
      const [selection, entries, proposals] = await db.batch([
        query(`
          SELECT p.page_token FROM grant AS g LEFT JOIN google_calendar_pull AS p ON p.subject = g.subject
        `).bind(...actor),
        query(`
          SELECT c.event_id, c.etag, c.title, c.starts_at, c.ends_at FROM ${selectedPull} ${current}
          WHERE c.ends_at > unixepoch() * 1000 AND (?6 IS NULL OR (c.starts_at, c.event_id) > (?6, ?7))
          ORDER BY c.starts_at, c.event_id LIMIT 21
        `).bind(...actor, input.afterStart ? Date.parse(input.afterStart) : null, input.afterId ?? null),
        query(`
          SELECT r.agenda_id, r.revision, r.change, r.title, r.starts_at, r.ends_at,
            a.version, a.status, a.title AS local_title, a.starts_at AS local_start, a.ends_at AS local_end
          ${reviewAccess}
          WHERE (?6 IS NULL OR (a.starts_at, a.id) > (?6, ?7))
          ORDER BY a.starts_at, a.id LIMIT ?8
        `).bind(...actor, input.afterReviewStart ? Date.parse(input.afterReviewStart) : null,
          input.afterReviewId ?? null, input.reviewPage ? 21 : 20),
      ])
      if (!selection?.results.length || !entries) return null
      const rows = entries.results as { event_id: string; etag: string; title: string; starts_at: number; ends_at: number }[]
      const page: GoogleImportCandidate[] = rows.slice(0, 20).map((row) => ({
        id: row.event_id, etag: row.etag, title: row.title,
        startsAt: new Date(row.starts_at).toISOString(), endsAt: new Date(row.ends_at).toISOString(),
      }))
      const last = rows.length > 20 ? page.at(-1) : undefined
      const snapshot = (title: string, start: number, end: number) => ({
        title, startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString(),
      })
      const reviews = (proposals?.results ?? []) as {
        agenda_id: string; revision: string; change: string; title: string; starts_at: number; ends_at: number
        version: number; status: 'scheduled' | 'cancelled'; local_title: string; local_start: number; local_end: number
      }[]
      const pending: GoogleAgendaReview[] = reviews.slice(0, 20).map((row) => ({
        agendaId: row.agenda_id, revision: row.revision, localVersion: row.version,
        local: { ...snapshot(row.local_title, row.local_start, row.local_end), status: row.status },
        google: row.change === 'cancel' ? null : snapshot(row.title, row.starts_at, row.ends_at),
      }))
      const lastReview = reviews.length > 20 ? pending.at(-1) : undefined
      return {
        entries: page, reviews: pending, next: last ? { start: last.startsAt, id: last.id } : null,
        ...(input.reviewPage ? { nextReview: lastReview ? { start: lastReview.local.startsAt, id: lastReview.agendaId } : null } : {}),
        moreFromGoogle: Boolean((selection.results[0] as { page_token: string | null } | undefined)?.page_token),
      }
    },

    async importEvent(id: string, etag: string, agendaId: string) {
      const imported = await query(`
        INSERT INTO google_calendar_imports(workspace_id, google_subject, calendar_id, event_id, agenda_id, imported_by, imported_at, source_etag)
        SELECT ?4, g.google_subject, g.calendar_id, c.event_id, ?8, g.subject, unixepoch(), c.etag
        FROM ${selectedPull} ${current}
        WHERE c.event_id = ?6 AND c.etag = ?7 AND c.ends_at > unixepoch() * 1000
          AND NOT EXISTS (SELECT 1 FROM agenda_google_sync AS s
            WHERE s.remote_id = c.event_id AND s.calendar_id = g.calendar_id AND s.google_subject = g.google_subject)
        ON CONFLICT(workspace_id, google_subject, calendar_id, event_id) DO NOTHING
        RETURNING agenda_id
      `).bind(...actor, id, etag, agendaId).first<{ agenda_id: string }>()
      if (imported) return { agendaId: imported.agenda_id, created: true }

      const existing = await query(`
        SELECT i.agenda_id FROM grant AS g JOIN google_calendar_imports AS i
          ON i.workspace_id = g.workspace_id AND i.google_subject = g.google_subject AND i.calendar_id = g.calendar_id
        WHERE i.event_id = ?6
      `).bind(...actor, id).first<{ agenda_id: string }>()
      return existing ? { agendaId: existing.agenda_id, created: false } : null
    },
    async decide(input: GoogleAgendaDecision) {
      return query(`
        INSERT INTO google_agenda_decisions(workspace_id, agenda_id, revision, actor_subject, local_version, choice, decided_at)
        SELECT ?4, a.id, r.revision, g.subject, a.version, ?9, unixepoch()
        ${reviewAccess}
        WHERE r.agenda_id = ?6 AND r.revision = ?7 AND a.version = ?8
          AND (?9 = 'local' OR a.status = 'scheduled')
          AND NOT EXISTS (SELECT 1 FROM agenda_google_sync AS s
            WHERE s.workspace_id = a.workspace_id AND s.agenda_id = a.id AND s.lease_expires_at > unixepoch())
        ON CONFLICT(workspace_id, agenda_id, revision) DO NOTHING
        RETURNING agenda_id
      `).bind(...actor, input.agendaId, input.revision, input.localVersion, input.choice).first<{ agenda_id: string }>()
    },
  }
}
