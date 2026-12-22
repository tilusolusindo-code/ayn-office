import type { AccessIdentity } from './identity'
import { mapMandates } from './repository'
import type { MandateRow } from './repository'

interface QueryClient {
  query<Row>(sql:string,params:(string|number|null)[]):Promise<{rows:Row[]}>
}

const activeSession = `
  FROM ayn_office.sessions s
  JOIN ayn_office.identities i ON i.subject=s.subject
  JOIN ayn_office.active_mandates m ON m.subject=i.subject
`
const validSession = `s.id_hash=$1 AND i.subject=$2 AND i.email=$3
  AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()`

/** PostgreSQL session pilot. The Worker continues to compose the D1 repository until cutover. */
export function postgresSessions(client:QueryClient) {
  return {
    async startSession(identity:AccessIdentity,idHash:string,expiresAt:number) {
      const {rows} = await client.query<{id_hash:string}>(`
        WITH started AS (
          INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at)
          SELECT $1,i.subject,ayn_office.epoch_seconds(),$4 FROM ayn_office.identities i
          WHERE i.subject=$2 AND i.email=$3 AND $4>ayn_office.epoch_seconds()
            AND EXISTS(SELECT 1 FROM ayn_office.active_mandates m WHERE m.subject=i.subject)
          ON CONFLICT(id_hash) DO NOTHING
          RETURNING id_hash,subject,started_at
        ), audited AS (
          INSERT INTO ayn_office.access_audit(action,actor_subject,occurred_at)
          SELECT 'session.started',subject,started_at FROM started
        )
        SELECT id_hash FROM started
      `,[idHash,identity.subject,identity.email,expiresAt])
      return rows.length===1
    },

    async revokeSession(idHash:string) {
      await client.query(`
        WITH revoked AS (
          UPDATE ayn_office.sessions SET revoked_at=ayn_office.epoch_seconds()
          WHERE id_hash=$1 AND revoked_at IS NULL AND expires_at>ayn_office.epoch_seconds()
          RETURNING subject,revoked_at
        )
        INSERT INTO ayn_office.access_audit(action,actor_subject,occurred_at)
        SELECT 'session.revoked',subject,revoked_at FROM revoked
      `,[idHash])
    },

    async listMandates(identity:AccessIdentity,idHash:string) {
      const {rows} = await client.query<MandateRow>(`
        SELECT m.id,m.workspace_id,w.name AS workspace_name,m.event_id,e.name AS event_name,
          m.division_id,d.name AS division_name,m.role,m.expires_at::double precision AS expires_at
        ${activeSession}
        JOIN ayn_office.workspaces w ON w.id=m.workspace_id
        LEFT JOIN ayn_office.access_events e ON e.workspace_id=m.workspace_id AND e.id=m.event_id
        LEFT JOIN ayn_office.access_divisions d ON d.workspace_id=m.workspace_id AND d.event_id=m.event_id AND d.id=m.division_id
        WHERE ${validSession}
        ORDER BY m.workspace_id,m.event_id NULLS FIRST,m.division_id NULLS FIRST,m.id
        LIMIT 100
      `,[idHash,identity.subject,identity.email])
      return mapMandates(rows)
    },

    async canReadScope(identity:AccessIdentity,idHash:string,workspaceId:string,eventId:string|null,divisionId:string|null) {
      const {rows} = await client.query(`
        SELECT 1 ${activeSession}
        WHERE ${validSession}
          AND m.workspace_id=$4
          AND (m.event_id IS NULL OR m.event_id=$5)
          AND (m.division_id IS NULL OR m.division_id=$6)
          AND ($5::text IS NULL OR EXISTS (SELECT 1 FROM ayn_office.access_events e WHERE e.workspace_id=$4 AND e.id=$5))
          AND ($6::text IS NULL OR EXISTS (SELECT 1 FROM ayn_office.access_divisions d WHERE d.workspace_id=$4 AND d.event_id=$5 AND d.id=$6))
        LIMIT 1
      `,[idHash,identity.subject,identity.email,workspaceId,eventId,divisionId])
      return rows.length>0
    },
  }
}
