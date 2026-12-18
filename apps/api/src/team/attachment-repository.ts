import { teamAttachmentMaxBytes, teamAttachmentMaxFiles } from '@ayn/contracts'
import type { TeamAttachmentCreate, TeamAttachmentsPage } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import type { AttachmentBucket } from '../env'
import { teamPermissions } from './scope'

const visibleTask = `
  , visible_task AS (
    SELECT t.id, t.assignment_generation, (active.id IS NOT NULL AND t.status <> 'completed') AS can_upload
    FROM permitted AS p JOIN team_tasks AS t ON t.assignee_mandate_id = p.id
    LEFT JOIN active_mandates AS active ON active.id = p.id
    WHERE t.id = ?5
  )
`
type Row = Omit<TeamAttachmentsPage['entries'][number], 'createdAt'> & { created_at: number }
type DownloadRow = { object_key: string; name: string; size: number; digest: string }

async function digest(bytes: ArrayBuffer) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function validAttachment(input: TeamAttachmentCreate, bytes: ArrayBuffer) {
  if (!bytes.byteLength || bytes.byteLength > teamAttachmentMaxBytes) return false
  const data = new Uint8Array(bytes)
  const starts = (...signature: number[]) => signature.every((byte, index) => data[index] === byte)
  const name = input.name.toLowerCase()
  switch (input.contentType) {
    case 'application/pdf': return name.endsWith('.pdf') && starts(37, 80, 68, 70, 45)
    case 'image/png': return name.endsWith('.png') && starts(137, 80, 78, 71, 13, 10, 26, 10)
    case 'image/jpeg': return /\.jpe?g$/.test(name) && starts(255, 216, 255)
    case 'text/plain':
      if (!name.endsWith('.txt')) return false
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
        for (let index = 0; index < text.length; index++) {
          const code = text.charCodeAt(index)
          if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127) return false
        }
        return true
      } catch { return false }
  }
}

export function attachmentRepository(db: D1Database, actor: readonly [string, string, string, string], bucket?: AttachmentBucket) {
  const query = (sql: string) => db.prepare(teamPermissions + visibleTask + sql)
  const access = (taskId: string) => query('SELECT can_upload, assignment_generation FROM visible_task')
    .bind(...actor, taskId).first<{ can_upload: number; assignment_generation: number }>()

  return {
    async attachments(taskId: string): Promise<TeamAttachmentsPage | null> {
      const [permission, page] = await db.batch([
        query('SELECT can_upload, assignment_generation FROM visible_task').bind(...actor, taskId),
        query(`
          SELECT a.id, a.name, a.content_type AS contentType, a.size, a.assignment_generation AS assignmentGeneration,
            i.email AS authorEmail, a.created_at
          FROM visible_task AS t JOIN team_task_attachments AS a ON a.task_id = t.id
          JOIN mandates AS m ON m.id = a.author_mandate_id JOIN identities AS i ON i.subject = m.subject
          ORDER BY a.created_at, a.id LIMIT ${teamAttachmentMaxFiles}
        `).bind(...actor, taskId),
      ])
      const allowed = permission?.results[0] as { can_upload: number; assignment_generation: number } | undefined
      if (!allowed || !page) return null
      return {
        canUpload: Boolean(bucket && allowed.can_upload && page.results.length < teamAttachmentMaxFiles),
        assignmentGeneration: allowed.assignment_generation,
        entries: (page.results as unknown as Row[]).map(({ created_at, ...entry }) =>
          ({ ...entry, createdAt: new Date(created_at * 1000).toISOString() })),
      }
    },

    async addAttachment(taskId: string, input: TeamAttachmentCreate, bytes: ArrayBuffer) {
      const allowed = await access(taskId)
      if (!allowed) return 'not_found'
      if (allowed.assignment_generation !== input.assignmentGeneration) return 'conflict'
      if (!bucket) return 'unavailable'
      const hash = await digest(bytes)
      const args = [...actor, taskId, input.id, input.assignmentGeneration, input.name, input.contentType, bytes.byteLength, hash] as const
      const replay = () => query(`
        SELECT 1 FROM visible_task AS t JOIN team_task_attachments AS a ON a.task_id = t.id
        WHERE a.id = ?6 AND a.author_mandate_id = ?4 AND t.assignment_generation = ?7 AND a.assignment_generation = ?7
          AND a.name = ?8 AND a.content_type = ?9 AND a.size = ?10 AND a.digest = ?11
      `).bind(...args).first()
      if (await replay()) return 'replayed'
      if (!allowed.can_upload || !await query(`
        SELECT 1 FROM visible_task AS t WHERE
          (SELECT count(*) FROM team_task_attachments WHERE task_id = t.id) < ${teamAttachmentMaxFiles}
      `).bind(...actor, taskId).first()) return 'conflict'
      // Every attempt uses a unique opaque key; a competing request cannot overwrite a committed file.
      const key = crypto.randomUUID()
      let uncertain = false
      try {
        await bucket.put(key, bytes)
        uncertain = true
        const inserted = await query(`
          INSERT INTO team_task_attachments(id, task_id, author_mandate_id, assignment_generation, name, content_type, size, digest, object_key, created_at)
          SELECT ?6, t.id, ?4, ?7, ?8, ?9, ?10, ?11, ?12, unixepoch() FROM visible_task AS t
          WHERE t.can_upload = 1 AND t.assignment_generation = ?7
            AND (SELECT count(*) FROM team_task_attachments WHERE task_id = t.id) < ${teamAttachmentMaxFiles}
          ON CONFLICT(id) DO NOTHING RETURNING id
        `).bind(...args, key).first()
        uncertain = false
        if (inserted) return 'created'
        await bucket.delete(key)
        if (await replay()) return 'replayed'
        return await access(taskId) ? 'conflict' : 'not_found'
      } catch {
        // If D1 acknowledgement failed, retain the object unless we can establish that metadata never committed.
        try {
          const committed = uncertain && await db.prepare('SELECT 1 FROM team_task_attachments WHERE object_key = ?').bind(key).first()
          if (!committed) await bucket.delete(key)
        } catch { /* inaccessible orphan; reconcile storage before enabling production */ }
        return 'unavailable'
      }
    },

    async downloadAttachment(taskId: string, attachmentId: string, generation: number) {
      const allowed = await access(taskId)
      if (!allowed) return { status: 'not_found' } as const
      if (allowed.assignment_generation !== generation) return { status: 'conflict' } as const
      if (!bucket) return { status: 'unavailable' } as const
      const args = [...actor, taskId, attachmentId, generation] as const
      const row = await query(`
        SELECT a.object_key, a.name, a.size, a.digest FROM visible_task AS t
        JOIN team_task_attachments AS a ON a.task_id = t.id WHERE a.id = ?6 AND t.assignment_generation = ?7
      `).bind(...args).first<DownloadRow>()
      if (!row) return { status: 'not_found' } as const
      const object = await bucket.get(row.object_key)
      if (!object || object.size !== row.size) return { status: 'unavailable' } as const
      const bytes = await object.arrayBuffer()
      if (bytes.byteLength !== row.size || await digest(bytes) !== row.digest) return { status: 'unavailable' } as const
      // Authorization at the point of disclosure, with atomic audit. No bytes are returned if access changed.
      const audit = await query(`
        INSERT INTO team_task_attachment_audit(attachment_id, task_id, actor_mandate_id, assignment_generation, action, occurred_at)
        SELECT a.id, t.id, ?4, ?7, 'downloaded', unixepoch() FROM visible_task AS t
        JOIN team_task_attachments AS a ON a.task_id = t.id
        WHERE a.id = ?6 AND t.assignment_generation = ?7 AND a.object_key = ?8 RETURNING id
      `).bind(...args, row.object_key).first()
      if (!audit) return { status: await access(taskId) ? 'conflict' : 'not_found' } as const
      return { status: 'ok', name: row.name, bytes } as const
    },
  }
}
