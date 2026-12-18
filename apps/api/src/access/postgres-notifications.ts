import type { AccessNotificationsPage, AccessNotificationsQuery } from '@ayn/contracts'
import type { AccessIdentity } from './identity'

interface QueryClient {
  query<Row>(sql:string,params:(string|number|null)[]):Promise<{rows:Row[]}>
}

const viewer=`WITH viewer AS (
  SELECT i.subject FROM ayn_office.sessions s JOIN ayn_office.identities i ON i.subject=s.subject
  WHERE s.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND s.revoked_at IS NULL
    AND s.expires_at>ayn_office.epoch_seconds()
    AND EXISTS (SELECT 1 FROM ayn_office.active_mandates active WHERE active.subject=i.subject)
)`
const visible=`n.recipient_subject=(SELECT subject FROM viewer) AND EXISTS (
  SELECT 1 FROM ayn_office.active_mandates active
  WHERE active.subject=n.recipient_subject AND active.workspace_id=m.workspace_id
    AND (n.kind='revoked' OR active.id=n.mandate_id)
)`
const utc=(seconds:string|number)=>new Date(Number(seconds)*1000).toISOString()

type Row = {
  id:string|null
  kind:'granted'|'renewed'|'handover'|'revoked'
  created_at:string
  read_at:string|null
  workspace_name:string|null
  event_name:string|null
  division_name:string|null
}

/** IAM notices only. Task and approval notice sources are added when their domains are ported. */
export function postgresNotifications(client:QueryClient,identity:AccessIdentity,idHash:string) {
  const actor=[idHash,identity.subject,identity.email]
  return {
    async list(cursor:AccessNotificationsQuery):Promise<AccessNotificationsPage|null> {
      const {rows}=await client.query<Row>(viewer+`
        SELECT inbox.* FROM viewer v LEFT JOIN LATERAL (
          SELECT n.id,n.kind,n.created_at::text,n.read_at::text,w.name AS workspace_name,
            e.name AS event_name,d.name AS division_name
          FROM ayn_office.access_notifications n JOIN ayn_office.mandates m ON m.id=n.mandate_id
          LEFT JOIN ayn_office.workspaces w ON n.kind<>'revoked' AND w.id=m.workspace_id
          LEFT JOIN ayn_office.access_events e ON e.workspace_id=w.id AND e.id=m.event_id
          LEFT JOIN ayn_office.access_divisions d ON d.workspace_id=w.id AND d.event_id=m.event_id AND d.id=m.division_id
          WHERE ${visible} AND ($4::numeric IS NULL OR (n.created_at,n.id)<($4::numeric,$5::text))
          ORDER BY n.created_at DESC,n.id DESC LIMIT 21
        ) AS inbox ON true
        ORDER BY inbox.created_at::bigint DESC,inbox.id DESC
      `,[...actor,cursor.beforeAt?Date.parse(cursor.beforeAt)/1000:null,cursor.beforeId??null])
      if (!rows.length) return null
      const entries=rows.slice(0,20).flatMap((row)=>row.id===null?[]:[{
        id:row.id,kind:row.kind,createdAt:utc(row.created_at),readAt:row.read_at===null?null:utc(row.read_at),
        scope:row.workspace_name===null?null:{
          workspaceName:row.workspace_name,eventName:row.event_name,divisionName:row.division_name,
        },
      }])
      const last=entries.at(-1)
      return {entries,next:rows.length>20&&last?{at:last.createdAt,id:last.id}:null}
    },

    async markRead(id:string) {
      const result=await client.query<{read_at:string}>(viewer+`
        UPDATE ayn_office.access_notifications n
        SET read_at=COALESCE(n.read_at,ayn_office.epoch_seconds())
        FROM ayn_office.mandates m WHERE m.id=n.mandate_id AND n.id=$4 AND ${visible}
        RETURNING n.read_at::text AS read_at
      `,[...actor,id])
      const row=result.rows[0]
      return row?utc(row.read_at):null
    },
  }
}
