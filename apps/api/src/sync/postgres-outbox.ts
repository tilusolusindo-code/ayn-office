import type { QueryClient } from '../access/postgres-delegation'
import { googleSyncStatus } from '@ayn/contracts'
import type { GoogleSyncStatus } from '@ayn/contracts'
import { postgresAgendaActor } from '../agenda/postgres-agenda'
import type { agendaSyncAccess, agendaSyncJobs, SyncJob } from './repository'
import type { AccessIdentity } from '../access/identity'

async function first<Row>(db: QueryClient, sql: string, args: (string | number | null)[]) {
  return (await db.query<Row>(sql, args)).rows[0] ?? null
}

const grantJoin = `
  JOIN ayn_office.google_calendar_connections AS g ON g.subject = s.subject AND g.workspace_id = s.workspace_id
    AND g.google_subject = s.google_subject AND g.calendar_id = s.calendar_id AND g.sync_generation = s.generation AND g.revoking = 0
`
const agendaJoin = 'JOIN ayn_office.agenda_entries AS a ON a.workspace_id = s.workspace_id AND a.id = s.agenda_id AND a.visibility = \'office\''
const mandate = `EXISTS (SELECT 1 FROM ayn_office.active_mandates AS m
  WHERE m.subject = s.subject AND m.workspace_id = s.workspace_id
    AND m.role IN ('owner', 'assistant') AND m.event_id IS NULL AND m.division_id IS NULL)`

export function postgresAgendaSyncAccess(db: QueryClient, identity: AccessIdentity, sessionHash: string, workspace: string): ReturnType<typeof agendaSyncAccess> {
  const actor = [sessionHash, identity.subject, identity.email, workspace] as const

  return {
    async status(agenda: string) {
      const row = await first<{
        id: string; subject: string | null; agenda_status: string; applied_version: number; version: number
        last_error: string | null; review_hold: number; meet_status: GoogleSyncStatus['meet']; meet_url: string | null; active: boolean; imported: boolean
      }>(db, postgresAgendaActor + `
        SELECT a.id, s.subject, a.status AS agenda_status, s.applied_version::double precision AS applied_version, a.version::double precision AS version, s.last_error, s.review_hold,
          s.meet_status, s.meet_url, g.subject IS NOT NULL AND ${mandate} AS active,
          EXISTS (SELECT 1 FROM ayn_office.google_calendar_imports i WHERE i.workspace_id = a.workspace_id AND i.agenda_id = a.id) AS imported
        FROM actor JOIN ayn_office.agenda_entries AS a ON a.workspace_id = $4 AND a.id = $5 AND a.visibility = 'office'
        LEFT JOIN ayn_office.agenda_google_sync AS s ON s.workspace_id = a.workspace_id AND s.agenda_id = a.id
        LEFT ${grantJoin}
      `, [...actor, agenda])
      if (!row) return undefined
      if (!row.subject) {
        return row.imported ? googleSyncStatus.parse({
          state: 'imported', meet: 'none', meetUrl: null, canManage: false,
        }) : null
      }
      const state = !row.active || row.last_error === 'google_reauth' ? 'paused'
        : row.review_hold ? 'review'
          : row.last_error === 'remote_conflict' ? 'conflict'
          : row.last_error === 'temporary' ? 'retry'
            : row.applied_version < row.version ? 'queued'
              : row.agenda_status === 'cancelled' ? 'cancelled' : 'synced'
      return googleSyncStatus.parse({
        state, canManage: row.subject === identity.subject,
        meet: row.agenda_status === 'cancelled' || row.review_hold ? 'none' : row.meet_status,
        meetUrl: row.agenda_status === 'cancelled' || row.review_hold ? null : row.meet_url,
      })
    },

    async connect(agenda: string, meet: boolean, remote: string) {
      return first<{ remote_id: string }>(db, postgresAgendaActor + `
        INSERT INTO ayn_office.agenda_google_sync(
          workspace_id, agenda_id, subject, calendar_id, google_subject, generation, remote_id, request_meet, meet_status
        )
        SELECT $4, a.id, actor.subject, g.calendar_id, g.google_subject, g.sync_generation, $7, $6,
          CASE WHEN $6=1 THEN 'pending' ELSE 'none' END
        FROM actor JOIN ayn_office.agenda_entries AS a ON a.workspace_id = $4 AND a.id = $5
        JOIN ayn_office.google_calendar_connections AS g ON g.subject = actor.subject AND g.workspace_id = $4
        WHERE a.visibility = 'office'
          AND NOT EXISTS (SELECT 1 FROM ayn_office.google_calendar_imports i WHERE i.workspace_id = a.workspace_id AND i.agenda_id = a.id)
          AND (a.status = 'scheduled' OR EXISTS (
            SELECT 1 FROM ayn_office.agenda_google_sync WHERE workspace_id = a.workspace_id AND agenda_id = a.id
              AND subject = actor.subject
          ))
          AND g.calendar_id IS NOT NULL AND g.sync_generation IS NOT NULL AND g.revoking = 0
        ON CONFLICT(workspace_id, agenda_id) DO UPDATE SET
          generation = excluded.generation, blocked_version = NULL, last_error = NULL, next_attempt_at = 0
        WHERE agenda_google_sync.subject = excluded.subject AND agenda_google_sync.calendar_id = excluded.calendar_id
          AND agenda_google_sync.google_subject = excluded.google_subject
          AND agenda_google_sync.generation <> excluded.generation
          AND agenda_google_sync.lease_expires_at <= ayn_office.epoch_seconds()
        RETURNING remote_id
      `, [...actor, agenda, Number(meet), remote])
    },

    async retry(agenda: string) {
      return first<{ remote_id: string }>(db, postgresAgendaActor + `
        UPDATE ayn_office.agenda_google_sync AS s SET blocked_version = NULL, last_error = NULL, next_attempt_at = 0
        WHERE s.workspace_id = $4 AND s.agenda_id = $5 AND s.subject = $2 AND s.lease_expires_at <= ayn_office.epoch_seconds() AND s.review_hold = 0
          AND EXISTS (SELECT 1 FROM actor)
          AND EXISTS (
            SELECT 1 FROM ayn_office.agenda_google_sync AS s2
            JOIN ayn_office.google_calendar_connections AS g ON g.subject = s2.subject AND g.workspace_id = s2.workspace_id
              AND g.google_subject = s2.google_subject AND g.calendar_id = s2.calendar_id
              AND g.sync_generation = s2.generation AND g.revoking = 0
            WHERE s2.workspace_id = s.workspace_id AND s2.agenda_id = s.agenda_id
          )
        RETURNING remote_id
      `, [...actor, agenda])
    },
  }
}

export function postgresAgendaSyncJobs(db: QueryClient): ReturnType<typeof agendaSyncJobs> {
  return {
    async claim(lease: string, target?: { workspace: string; agenda: string; subject: string }) {
      return first<{ remote_id: string }>(db, `
        UPDATE ayn_office.agenda_google_sync SET lease = $1, lease_expires_at = ayn_office.epoch_seconds() + 90
        WHERE remote_id = (
          SELECT s.remote_id FROM ayn_office.agenda_google_sync AS s ${agendaJoin} ${grantJoin}
          WHERE s.lease_expires_at <= ayn_office.epoch_seconds() AND s.next_attempt_at <= ayn_office.epoch_seconds()
            AND s.review_hold = 0 AND g.api_retry_at <= ayn_office.epoch_seconds() AND ${mandate}
            AND (s.applied_version < a.version OR (s.meet_status = 'pending' AND a.status = 'scheduled'))
            AND (s.blocked_version IS NULL OR s.blocked_version < a.version)
            AND ($2::text IS NULL OR (s.workspace_id = $2 AND s.agenda_id = $3 AND s.subject = $4))
          ORDER BY s.next_attempt_at, s.workspace_id COLLATE "C", s.agenda_id COLLATE "C"
          LIMIT 1 FOR UPDATE OF s SKIP LOCKED
        )
        RETURNING remote_id
      `, [lease, target?.workspace ?? null, target?.agenda ?? null, target?.subject ?? null])
    },

    async load(remote: string, lease: string, minimumLeaseSeconds = 0) {
      return first<SyncJob>(db, `
        SELECT s.workspace_id, s.agenda_id, s.subject, s.calendar_id, s.remote_id, s.request_meet, s.applied_version::double precision AS applied_version,
          a.version::double precision AS version, a.title, a.starts_at::double precision AS starts_at, a.ends_at::double precision AS ends_at, a.status, g.refresh_sealed, s.generation, s.accepted_fingerprint
        FROM ayn_office.agenda_google_sync AS s ${agendaJoin} ${grantJoin}
        WHERE s.remote_id = $1 AND s.lease = $2 AND s.lease_expires_at > ayn_office.epoch_seconds() + $3 AND s.review_hold = 0 AND g.api_retry_at <= ayn_office.epoch_seconds() AND ${mandate}
      `, [remote, lease, minimumLeaseSeconds])
    },

    async finish(job: SyncJob, lease: string, result: {
      meet: GoogleSyncStatus['meet']; url: string | null; clearAccepted?: boolean
    }) {
      await db.query(`
        UPDATE ayn_office.agenda_google_sync SET applied_version = $1, meet_status = $2, meet_url = $3,
          accepted_fingerprint = CASE WHEN $4::int=1 THEN NULL ELSE accepted_fingerprint END,
          next_attempt_at = ayn_office.epoch_seconds() + $5, blocked_version = NULL, last_error = NULL,
          lease = NULL, lease_expires_at = 0
        WHERE remote_id = $6 AND lease = $7
      `, [job.version, result.meet, result.url, Number(result.clearAccepted ?? false), result.meet === 'pending' ? 60 : 0, job.remote_id, lease])
    },

    async cooldown(job: SyncJob, seconds: number) {
      await db.query(`
        UPDATE ayn_office.google_calendar_connections SET api_retry_at = GREATEST(api_retry_at, ayn_office.epoch_seconds() + $1)
        WHERE subject = $2 AND workspace_id = $3 AND sync_generation = $4
      `, [seconds, job.subject, job.workspace_id, job.generation])
    },

    async release(remote: string, lease: string, failure?: { error: string; blockedVersion: number | null }) {
      await db.query(`
        UPDATE ayn_office.agenda_google_sync SET next_attempt_at = ayn_office.epoch_seconds() + $1, last_error = $2, blocked_version = $3,
          lease = NULL, lease_expires_at = 0
        WHERE remote_id = $4 AND lease = $5
      `, [failure?.error === 'temporary' ? 120 : 0, failure?.error ?? null,
        failure?.blockedVersion ?? null, remote, lease])
    },
  }
}
