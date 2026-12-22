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
  kind:AccessNotificationsPage['entries'][number]['kind']
  created_at:string
  read_at:string|null
  workspace_name:string|null
  event_name:string|null
  division_name:string|null
  task_title:string|null
  task_due_at:string|null
  approval_title:string|null
}

const taskSource=`
  UNION ALL
  SELECT n.id,n.kind,n.created_at,n.read_at,w.name,e.name,d.name,n.task_title,n.task_due_at,NULL::text
  FROM ayn_office.visible_team_task_notifications n JOIN ayn_office.workspaces w ON w.id=n.workspace_id
  LEFT JOIN ayn_office.access_events e ON e.workspace_id=w.id AND e.id=n.event_id
  LEFT JOIN ayn_office.access_divisions d ON d.workspace_id=w.id AND d.event_id=n.event_id AND d.id=n.division_id
  WHERE n.recipient_subject=(SELECT subject FROM viewer)
  UNION ALL
  SELECT n.id,n.kind,n.created_at,n.read_at,w.name,e.name,d.name,n.task_title,n.task_due_at,NULL::text
  FROM ayn_office.visible_team_comment_notifications n JOIN ayn_office.workspaces w ON w.id=n.workspace_id
  LEFT JOIN ayn_office.access_events e ON e.workspace_id=w.id AND e.id=n.event_id
  LEFT JOIN ayn_office.access_divisions d ON d.workspace_id=w.id AND d.event_id=n.event_id AND d.id=n.division_id
  WHERE n.recipient_subject=(SELECT subject FROM viewer)
  UNION ALL
  SELECT n.id,n.kind,n.created_at,n.read_at,w.name,e.name,d.name,NULL::text,NULL::bigint,n.approval_title
  FROM ayn_office.visible_approval_notifications n JOIN ayn_office.workspaces w ON w.id=n.workspace_id
  LEFT JOIN ayn_office.access_events e ON e.workspace_id=w.id AND e.id=n.event_id
  LEFT JOIN ayn_office.access_divisions d ON d.workspace_id=w.id AND d.event_id=n.event_id AND d.id=n.division_id
  WHERE n.recipient_subject=(SELECT subject FROM viewer)`

export function postgresNotifications(client:QueryClient,identity:AccessIdentity,idHash:string,withTasks=false) {
  const actor=[idHash,identity.subject,identity.email]
  return {
    async list(cursor:AccessNotificationsQuery):Promise<AccessNotificationsPage|null> {
      const {rows}=await client.query<Row>(viewer+`
        , combined AS (
          SELECT n.id,n.kind,n.created_at,n.read_at,w.name AS workspace_name,e.name AS event_name,
            d.name AS division_name,NULL::text AS task_title,NULL::bigint AS task_due_at,NULL::text AS approval_title
          FROM ayn_office.access_notifications n JOIN ayn_office.mandates m ON m.id=n.mandate_id
          LEFT JOIN ayn_office.workspaces w ON n.kind<>'revoked' AND w.id=m.workspace_id
          LEFT JOIN ayn_office.access_events e ON e.workspace_id=w.id AND e.id=m.event_id
          LEFT JOIN ayn_office.access_divisions d ON d.workspace_id=w.id AND d.event_id=m.event_id AND d.id=m.division_id
          WHERE ${visible}
          ${withTasks?taskSource:''}
        )
        SELECT inbox.* FROM viewer v LEFT JOIN LATERAL (
          SELECT * FROM combined WHERE $4::numeric IS NULL OR (created_at,id COLLATE "C")<($4::numeric,$5::text)
          ORDER BY created_at DESC,id COLLATE "C" DESC LIMIT 21
        ) AS inbox ON true
        ORDER BY inbox.created_at DESC,inbox.id COLLATE "C" DESC
      `,[...actor,cursor.beforeAt?Date.parse(cursor.beforeAt)/1000:null,cursor.beforeId??null])
      if (!rows.length) return null
      const entries=rows.slice(0,20).flatMap((row)=>row.id===null?[]:[{
        id:row.id,kind:row.kind,createdAt:utc(row.created_at),readAt:row.read_at===null?null:utc(row.read_at),
        ...(row.task_title!==null&&row.task_due_at!==null?{task:{title:row.task_title,dueAt:utc(row.task_due_at)}}:{}),
        ...(row.approval_title!==null?{approval:{title:row.approval_title}}:{}),
        scope:row.workspace_name===null?null:{
          workspaceName:row.workspace_name,eventName:row.event_name,divisionName:row.division_name,
        },
      }])
      const last=entries.at(-1)
      return {entries,next:rows.length>20&&last?{at:last.createdAt,id:last.id}:null}
    },

    async markRead(id:string) {
      const result=await client.query<{read_at:string}>(viewer+(withTasks&&id.startsWith('a')&&id.length===33?`
        UPDATE ayn_office.approval_notifications n SET read_at=COALESCE(n.read_at,ayn_office.epoch_seconds())
        WHERE n.id=(SELECT id FROM ayn_office.visible_approval_notifications
          WHERE id=$4 AND recipient_subject=(SELECT subject FROM viewer))
        RETURNING n.read_at::text AS read_at
      `:withTasks&&id.startsWith('c')&&id.length===33?`
        UPDATE ayn_office.team_task_comment_notifications n SET read_at=COALESCE(n.read_at,ayn_office.epoch_seconds())
        WHERE n.id=(SELECT id FROM ayn_office.visible_team_comment_notifications
          WHERE id=$4 AND recipient_subject=(SELECT subject FROM viewer))
        RETURNING n.read_at::text AS read_at
      `:withTasks&&id.startsWith('t')?`
        UPDATE ayn_office.team_task_notifications n SET read_at=COALESCE(n.read_at,ayn_office.epoch_seconds())
        WHERE n.id=(SELECT id FROM ayn_office.visible_team_task_notifications
          WHERE id=$4 AND recipient_subject=(SELECT subject FROM viewer))
        RETURNING n.read_at::text AS read_at
      `:`
        UPDATE ayn_office.access_notifications n
        SET read_at=COALESCE(n.read_at,ayn_office.epoch_seconds())
        FROM ayn_office.mandates m WHERE m.id=n.mandate_id AND n.id=$4 AND ${visible}
        RETURNING n.read_at::text AS read_at
      `),[...actor,id])
      const row=result.rows[0]
      return row?utc(row.read_at):null
    },
  }
}
