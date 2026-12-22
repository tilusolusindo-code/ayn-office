import type { D1Database } from '@cloudflare/workers-types'
import { googleSyncStatus } from '@ayn/contracts'
import type { GoogleSyncStatus } from '@ayn/contracts'
import { workspaceAgendaActor } from '../agenda/repository'
import type { AccessIdentity } from '../access/identity'

export interface SyncJob {
  workspace_id: string
  agenda_id: string
  subject: string
  calendar_id: string
  remote_id: string
  request_meet: number
  applied_version: number
  accepted_fingerprint: string | null
  version: number
  title: string
  starts_at: number
  ends_at: number
  status: 'scheduled' | 'cancelled'
  refresh_sealed: string
  generation: string
}

const grantJoin = `
  JOIN google_calendar_connections AS g ON g.subject = s.subject AND g.workspace_id = s.workspace_id
    AND g.google_subject = s.google_subject AND g.calendar_id = s.calendar_id AND g.sync_generation = s.generation AND g.revoking = 0
`
const agendaJoin = 'JOIN agenda_entries AS a ON a.workspace_id = s.workspace_id AND a.id = s.agenda_id AND a.visibility = \'office\''
const mandate = `EXISTS (SELECT 1 FROM active_mandates AS m
  WHERE m.subject = s.subject AND m.workspace_id = s.workspace_id
    AND m.role IN ('owner', 'assistant') AND m.event_id IS NULL AND m.division_id IS NULL)`

export function agendaSyncAccess(db: D1Database, identity: AccessIdentity, sessionHash: string, workspace: string) {
  const actor = [sessionHash, identity.subject, identity.email, workspace] as const
  const query = (sql: string) => db.prepare(workspaceAgendaActor + sql)

  return {
    async status(agenda: string) {
      const row = await query(`
        SELECT a.id, s.subject, a.status AS agenda_status, s.applied_version, a.version, s.last_error, s.review_hold,
          s.meet_status, s.meet_url, g.subject IS NOT NULL AND ${mandate} AS active,
          EXISTS (SELECT 1 FROM google_calendar_imports i WHERE i.workspace_id = a.workspace_id AND i.agenda_id = a.id) AS imported
        FROM actor JOIN agenda_entries AS a ON a.workspace_id = ?4 AND a.id = ?5 AND a.visibility = 'office'
        LEFT JOIN agenda_google_sync AS s ON s.workspace_id = a.workspace_id AND s.agenda_id = a.id
        LEFT ${grantJoin}
      `).bind(...actor, agenda).first<{
        id: string; subject: string | null; agenda_status: string; applied_version: number; version: number
        last_error: string | null; review_hold: number; meet_status: GoogleSyncStatus['meet']; meet_url: string | null; active: number; imported: number
      }>()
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
      return query(`
        INSERT INTO agenda_google_sync(
          workspace_id, agenda_id, subject, calendar_id, google_subject, generation, remote_id, request_meet, meet_status
        )
        SELECT ?4, a.id, actor.subject, g.calendar_id, g.google_subject, g.sync_generation, ?7, ?6,
          CASE WHEN ?6 THEN 'pending' ELSE 'none' END
        FROM actor JOIN agenda_entries AS a ON a.workspace_id = ?4 AND a.id = ?5
        JOIN google_calendar_connections AS g ON g.subject = actor.subject AND g.workspace_id = ?4
        WHERE a.visibility = 'office'
          AND NOT EXISTS (SELECT 1 FROM google_calendar_imports i WHERE i.workspace_id = a.workspace_id AND i.agenda_id = a.id)
          AND (a.status = 'scheduled' OR EXISTS (
            SELECT 1 FROM agenda_google_sync WHERE workspace_id = a.workspace_id AND agenda_id = a.id
              AND subject = actor.subject
          ))
          AND g.calendar_id IS NOT NULL AND g.sync_generation IS NOT NULL AND g.revoking = 0
        ON CONFLICT(workspace_id, agenda_id) DO UPDATE SET
          generation = excluded.generation, blocked_version = NULL, last_error = NULL, next_attempt_at = 0
        WHERE agenda_google_sync.subject = excluded.subject AND agenda_google_sync.calendar_id = excluded.calendar_id
          AND agenda_google_sync.google_subject = excluded.google_subject
          AND agenda_google_sync.generation <> excluded.generation
          AND agenda_google_sync.lease_expires_at <= unixepoch()
        RETURNING remote_id
      `).bind(...actor, agenda, Number(meet), remote).first()
    },

    async retry(agenda: string) {
      return query(`
        UPDATE agenda_google_sync AS s SET blocked_version = NULL, last_error = NULL, next_attempt_at = 0
        WHERE s.workspace_id = ?4 AND s.agenda_id = ?5 AND s.subject = ?2 AND s.lease_expires_at <= unixepoch() AND s.review_hold = 0
          AND EXISTS (SELECT 1 FROM actor)
          AND EXISTS (
            SELECT 1 FROM agenda_google_sync AS s2
            JOIN google_calendar_connections AS g ON g.subject = s2.subject AND g.workspace_id = s2.workspace_id
              AND g.google_subject = s2.google_subject AND g.calendar_id = s2.calendar_id
              AND g.sync_generation = s2.generation AND g.revoking = 0
            WHERE s2.workspace_id = s.workspace_id AND s2.agenda_id = s.agenda_id
          )
        RETURNING remote_id
      `).bind(...actor, agenda).first()
    },
  }
}

export function agendaSyncJobs(db: D1Database) {
  return {
    async claim(lease: string, target?: { workspace: string; agenda: string; subject: string }) {
      return db.prepare(`
        UPDATE agenda_google_sync SET lease = ?1, lease_expires_at = unixepoch() + 90
        WHERE remote_id = (
          SELECT s.remote_id FROM agenda_google_sync AS s ${agendaJoin} ${grantJoin}
          WHERE s.lease_expires_at <= unixepoch() AND s.next_attempt_at <= unixepoch()
            AND s.review_hold = 0 AND g.api_retry_at <= unixepoch() AND ${mandate}
            AND (s.applied_version < a.version OR (s.meet_status = 'pending' AND a.status = 'scheduled'))
            AND (s.blocked_version IS NULL OR s.blocked_version < a.version)
            AND (?2 IS NULL OR (s.workspace_id = ?2 AND s.agenda_id = ?3 AND s.subject = ?4))
          ORDER BY s.next_attempt_at, s.workspace_id, s.agenda_id LIMIT 1
        )
        RETURNING remote_id
      `).bind(lease, target?.workspace ?? null, target?.agenda ?? null, target?.subject ?? null).first<{ remote_id: string }>()
    },

    async load(remote: string, lease: string, minimumLeaseSeconds = 0) {
      return db.prepare(`
        SELECT s.workspace_id, s.agenda_id, s.subject, s.calendar_id, s.remote_id, s.request_meet, s.applied_version,
          a.version, a.title, a.starts_at, a.ends_at, a.status, g.refresh_sealed, s.generation, s.accepted_fingerprint
        FROM agenda_google_sync AS s ${agendaJoin} ${grantJoin}
        WHERE s.remote_id = ? AND s.lease = ? AND s.lease_expires_at > unixepoch() + ? AND s.review_hold = 0 AND g.api_retry_at <= unixepoch() AND ${mandate}
      `).bind(remote, lease, minimumLeaseSeconds).first<SyncJob>()
    },

    async finish(job: SyncJob, lease: string, result: {
      meet: GoogleSyncStatus['meet']; url: string | null; clearAccepted?: boolean
    }) {
      await db.prepare(`
        UPDATE agenda_google_sync SET applied_version = ?, meet_status = ?, meet_url = ?,
          accepted_fingerprint = CASE WHEN ? THEN NULL ELSE accepted_fingerprint END,
          next_attempt_at = unixepoch() + ?, blocked_version = NULL, last_error = NULL,
          lease = NULL, lease_expires_at = 0
        WHERE remote_id = ? AND lease = ?
      `).bind(job.version, result.meet, result.url, Number(result.clearAccepted ?? false), result.meet === 'pending' ? 60 : 0, job.remote_id, lease).run()
    },

    async cooldown(job: SyncJob, seconds: number) {
      await db.prepare(`
        UPDATE google_calendar_connections SET api_retry_at = MAX(api_retry_at, unixepoch() + ?)
        WHERE subject = ? AND workspace_id = ? AND sync_generation = ?
      `).bind(seconds, job.subject, job.workspace_id, job.generation).run()
    },

    async release(remote: string, lease: string, failure?: { error: string; blockedVersion: number | null }) {
      await db.prepare(`
        UPDATE agenda_google_sync SET next_attempt_at = unixepoch() + ?, last_error = ?, blocked_version = ?,
          lease = NULL, lease_expires_at = 0
        WHERE remote_id = ? AND lease = ?
      `).bind(failure?.error === 'temporary' ? 120 : 0, failure?.error ?? null,
        failure?.blockedVersion ?? null, remote, lease).run()
    },
  }
}
