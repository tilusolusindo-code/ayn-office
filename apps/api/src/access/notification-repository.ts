import type { AccessNotificationsPage, AccessNotificationsQuery } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import type { AccessIdentity } from './identity'

const limit = 20
const utc = (seconds: number) => new Date(seconds * 1000).toISOString()

const viewer = `
  WITH viewer AS (
    SELECT i.subject FROM sessions AS s JOIN identities AS i ON i.subject = s.subject
    WHERE s.id_hash = ?1 AND i.subject = ?2 AND i.email = ?3
      AND s.revoked_at IS NULL AND s.expires_at > unixepoch()
      AND EXISTS (SELECT 1 FROM active_mandates AS m WHERE m.subject = i.subject)
  )
`

// Revocation is an identity-level notice while the recipient remains in the workspace.
// Other notices require the original grant and can include its current scope labels.
const visible = `
  n.recipient_subject = (SELECT subject FROM viewer)
  AND EXISTS (
    SELECT 1 FROM active_mandates AS active WHERE active.subject = n.recipient_subject
      AND active.workspace_id = m.workspace_id AND (n.kind = 'revoked' OR active.id = n.mandate_id)
  )
`

type Entry = AccessNotificationsPage['entries'][number]
interface NoticeRow {
  id: string
  kind: Entry['kind']
  created_at: number
  read_at: number | null
  workspace_name: string | null
  event_name: string | null
  division_name: string | null
  task_title: string | null
  task_due_at: number | null
  approval_title: string | null
}

export function notificationRepository(db: D1Database, identity: AccessIdentity, sessionHash: string) {
  const actor = [sessionHash, identity.subject, identity.email] as const
  const query = (sql: string) => db.prepare(viewer + sql)

  return {
    async list(cursor: AccessNotificationsQuery): Promise<AccessNotificationsPage | null> {
      const [permission, page] = await db.batch([
        query('SELECT 1 FROM viewer').bind(...actor),
        query(`
          , inbox AS (
          SELECT n.id, n.kind, n.created_at, n.read_at, w.name AS workspace_name,
            e.name AS event_name, d.name AS division_name, NULL AS task_title, NULL AS task_due_at, NULL AS approval_title
          FROM access_notifications AS n JOIN mandates AS m ON m.id = n.mandate_id
          LEFT JOIN workspaces AS w ON n.kind <> 'revoked' AND w.id = m.workspace_id
          LEFT JOIN access_events AS e ON w.id = e.workspace_id AND e.id = m.event_id
          LEFT JOIN access_divisions AS d ON w.id = d.workspace_id AND d.event_id = m.event_id AND d.id = m.division_id
          WHERE ${visible}
          UNION ALL
          SELECT n.id, n.kind, n.created_at, n.read_at, w.name, e.name, d.name, n.task_title, n.task_due_at, NULL
          FROM visible_team_task_notifications AS n
          JOIN workspaces AS w ON w.id = n.workspace_id
          LEFT JOIN access_events AS e ON w.id = e.workspace_id AND e.id = n.event_id
          LEFT JOIN access_divisions AS d ON w.id = d.workspace_id AND d.event_id = n.event_id AND d.id = n.division_id
          WHERE n.recipient_subject = (SELECT subject FROM viewer)
          UNION ALL
          SELECT n.id, n.kind, n.created_at, n.read_at, w.name, e.name, d.name, NULL, NULL, n.approval_title
          FROM visible_approval_notifications AS n
          JOIN workspaces AS w ON w.id = n.workspace_id
          LEFT JOIN access_events AS e ON w.id = e.workspace_id AND e.id = n.event_id
          LEFT JOIN access_divisions AS d ON w.id = d.workspace_id AND d.event_id = n.event_id AND d.id = n.division_id
          WHERE n.recipient_subject = (SELECT subject FROM viewer)
          UNION ALL
          SELECT n.id, n.kind, n.created_at, n.read_at, w.name, e.name, d.name, n.task_title, n.task_due_at, NULL
          FROM visible_team_comment_notifications AS n
          JOIN workspaces AS w ON w.id = n.workspace_id
          LEFT JOIN access_events AS e ON w.id = e.workspace_id AND e.id = n.event_id
          LEFT JOIN access_divisions AS d ON w.id = d.workspace_id AND d.event_id = n.event_id AND d.id = n.division_id
          WHERE n.recipient_subject = (SELECT subject FROM viewer)
          )
          SELECT * FROM inbox
          WHERE (?4 IS NULL OR (created_at, id) < (?4, ?5))
          ORDER BY created_at DESC, id DESC LIMIT ?6
        `).bind(...actor, cursor.beforeAt ? Date.parse(cursor.beforeAt) / 1000 : null, cursor.beforeId ?? null, limit + 1),
      ])
      if (!permission?.results.length || !page) return null
      const rows = page.results as unknown as NoticeRow[]
      const entries = rows.slice(0, limit).map((row) => ({
        id: row.id, kind: row.kind, createdAt: utc(row.created_at),
        readAt: row.read_at === null ? null : utc(row.read_at),
        ...(row.task_title !== null && row.task_due_at !== null
          ? { task: { title: row.task_title, dueAt: utc(row.task_due_at) } } : {}),
        ...(row.approval_title !== null ? { approval: { title: row.approval_title } } : {}),
        scope: row.workspace_name === null ? null : {
          workspaceName: row.workspace_name, eventName: row.event_name, divisionName: row.division_name,
        },
      }))
      const last = rows.length > limit ? entries.at(-1) : undefined
      return { entries, next: last ? { at: last.createdAt, id: last.id } : null }
    },

    async markRead(id: string) {
      const row = await query(id.startsWith('c') && id.length === 33 ? `
        UPDATE team_task_comment_notifications SET read_at = COALESCE(read_at, unixepoch())
        WHERE id = (
          SELECT id FROM visible_team_comment_notifications
          WHERE id = ?4 AND recipient_subject = (SELECT subject FROM viewer)
        )
        RETURNING read_at
      ` : id.startsWith('a') && id.length === 33 ? `
        UPDATE approval_notifications SET read_at = COALESCE(read_at, unixepoch())
        WHERE id = (
          SELECT id FROM visible_approval_notifications
          WHERE id = ?4 AND recipient_subject = (SELECT subject FROM viewer)
        )
        RETURNING read_at
      ` : id.startsWith('t') ? `
        UPDATE team_task_notifications SET read_at = COALESCE(read_at, unixepoch())
        WHERE id = (
          SELECT id FROM visible_team_task_notifications
          WHERE id = ?4 AND recipient_subject = (SELECT subject FROM viewer)
        )
        RETURNING read_at
      ` : `
        UPDATE access_notifications SET read_at = COALESCE(read_at, unixepoch())
        WHERE id = (
          SELECT n.id FROM access_notifications AS n JOIN mandates AS m ON m.id = n.mandate_id
          WHERE n.id = ?4 AND ${visible}
        )
        RETURNING read_at
      `).bind(...actor, id).first<{ read_at: number }>()
      return row ? { readAt: utc(row.read_at) } : null
    },
  }
}
