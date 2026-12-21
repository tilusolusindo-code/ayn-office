import type { QueryClient } from '../access/postgres-delegation'
import type { GoogleCalendarOption } from '@ayn/contracts'
import type { AccessIdentity } from '../access/identity'
import type { googleRepository } from './repository'

interface Connection {
  workspace_id: string
  google_email: string
  calendar_id: string | null
  calendar_name: string | null
  calendar_timezone: string | null
  revoking: number
}

interface ClaimedState {
  workspace_id: string
  verifier_sealed: string
}

// Input expressions are fixed SQL aliases or numbered parameters, never values from requests.
const allowed = (workspace: '$4' | 'google_oauth_states.workspace_id') => `EXISTS (
  SELECT 1 FROM ayn_office.sessions AS s
  JOIN ayn_office.identities AS i ON i.subject = s.subject
  JOIN ayn_office.active_mandates AS m ON m.subject = i.subject
  WHERE s.id_hash = $1 AND s.subject = $2 AND i.email = $3
    AND s.revoked_at IS NULL AND s.expires_at > ayn_office.epoch_seconds()
    AND m.workspace_id = ${workspace} AND m.event_id IS NULL AND m.division_id IS NULL
    AND m.role IN ('owner', 'assistant')
)`

export function postgresGoogle(db: QueryClient, identity: AccessIdentity, sessionHash: string): ReturnType<typeof googleRepository> {
  const actor = [sessionHash, identity.subject, identity.email] as const
  async function first<Row>(statement: string, params: (string | number | null)[]) {
    return (await db.query<Row>(statement, params)).rows[0] ?? null
  }

  return {
    async status(workspace: string) {
      return first<Connection | { workspace_id: null }>(`
        SELECT c.workspace_id, c.google_email, c.calendar_id, c.calendar_name, c.calendar_timezone, c.revoking
        FROM ayn_office.identities AS i LEFT JOIN ayn_office.google_calendar_connections AS c ON c.subject = i.subject
        WHERE i.subject = $2 AND ${allowed('$4')}
      `, [...actor, workspace])
    },

    async begin(workspace: string, stateHash: string, verifier: string, redirect: string) {
      return first<{ state_hash: string }>(`
        INSERT INTO ayn_office.google_oauth_states(subject, workspace_id, session_hash, state_hash, verifier_sealed, redirect_uri, expires_at)
        SELECT $2, $4, $1, $5, $6, $7, ayn_office.epoch_seconds() + 600
        WHERE ${allowed('$4')} AND NOT EXISTS (SELECT 1 FROM ayn_office.google_calendar_connections WHERE subject = $2)
        ON CONFLICT(subject) DO UPDATE SET workspace_id = excluded.workspace_id, session_hash = excluded.session_hash,
          state_hash = excluded.state_hash, verifier_sealed = excluded.verifier_sealed,
          redirect_uri = excluded.redirect_uri, expires_at = excluded.expires_at, claimed_at = NULL
        WHERE google_oauth_states.claimed_at IS NULL OR google_oauth_states.claimed_at <= ayn_office.epoch_seconds() - 60
        RETURNING state_hash
      `, [...actor, workspace, stateHash, verifier, redirect])
    },

    async claim(stateHash: string, redirect: string) {
      return first<ClaimedState>(`
        UPDATE ayn_office.google_oauth_states SET claimed_at = ayn_office.epoch_seconds()
        WHERE subject = $2 AND session_hash = $1 AND state_hash = $4 AND redirect_uri = $5
          AND expires_at > ayn_office.epoch_seconds() AND claimed_at IS NULL
          AND ${allowed('google_oauth_states.workspace_id')}
          AND NOT EXISTS (SELECT 1 FROM ayn_office.google_calendar_connections WHERE subject = $2)
        RETURNING workspace_id, verifier_sealed
      `, [...actor, stateHash, redirect])
    },

    async save(workspace: string, stateHash: string, googleSubject: string, googleEmail: string, sealed: string) {
      return first<{ workspace_id: string }>(`
        INSERT INTO ayn_office.google_calendar_connections(subject, workspace_id, google_subject, google_email, refresh_sealed, created_at)
        SELECT $2, $4, $6, $7, $8, ayn_office.epoch_seconds()
        FROM ayn_office.google_oauth_states
        WHERE subject = $2 AND session_hash = $1 AND workspace_id = $4 AND state_hash = $5
          AND claimed_at > ayn_office.epoch_seconds() - 60 AND ${allowed('$4')}
        ON CONFLICT DO NOTHING
        RETURNING workspace_id
      `, [...actor, workspace, stateHash, googleSubject, googleEmail, sealed])
    },

    async discardState(stateHash: string) {
      await db.query(`
        DELETE FROM ayn_office.google_oauth_states WHERE subject = $1 AND session_hash = $2 AND state_hash = $3
      `, [identity.subject, sessionHash, stateHash])
    },

    async grant(workspace: string) {
      return first<{ refresh_sealed: string; calendar_id: string | null; google_subject: string; google_email: string; sync_generation: string }>(`
        SELECT refresh_sealed, calendar_id, google_subject, google_email, sync_generation FROM ayn_office.google_calendar_connections
        WHERE subject = $2 AND workspace_id = $4 AND revoking = 0 AND ${allowed('$4')}
      `, [...actor, workspace])
    },

    async select(workspace: string, sealed: string, option: GoogleCalendarOption) {
      return first<{ calendar_id: string }>(`
        UPDATE ayn_office.google_calendar_connections SET calendar_id = $6, calendar_name = $7, calendar_timezone = $8
        WHERE subject = $2 AND workspace_id = $4 AND refresh_sealed = $5 AND revoking = 0 AND ${allowed('$4')}
        RETURNING calendar_id
      `, [...actor, workspace, sealed, option.id, option.name, option.timeZone])
    },

    async claimRevocation(workspace: string) {
      return first<{ refresh_sealed: string; revocation_claimed_at: number }>(`
        UPDATE ayn_office.google_calendar_connections SET revoking = 1, revocation_claimed_at = ayn_office.epoch_seconds()
        WHERE subject = $2 AND workspace_id = $4 AND ${allowed('$4')}
          AND (revocation_claimed_at IS NULL OR revocation_claimed_at <= ayn_office.epoch_seconds() - 60)
        RETURNING refresh_sealed, revocation_claimed_at::double precision AS revocation_claimed_at
      `, [...actor, workspace])
    },

    async finishRevocation(workspace: string, sealed: string, claimedAt: number) {
      await db.query(`
        DELETE FROM ayn_office.google_calendar_connections WHERE subject = $1 AND workspace_id = $2
          AND revoking = 1 AND refresh_sealed = $3 AND revocation_claimed_at = $4
      `, [identity.subject, workspace, sealed, claimedAt])
    },

    async retryRevocation(workspace: string, sealed: string, claimedAt: number) {
      await db.query(`
        UPDATE ayn_office.google_calendar_connections SET revocation_claimed_at = NULL
        WHERE subject = $1 AND workspace_id = $2 AND revoking = 1
          AND refresh_sealed = $3 AND revocation_claimed_at = $4
      `, [identity.subject, workspace, sealed, claimedAt])
    },
  }
}
