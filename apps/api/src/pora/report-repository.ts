import type { PoraReportDraft, PoraReportView } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import type { AccessIdentity } from '../access/identity'
import { poraActorScope } from './scope'

const completedEvent = `
  FROM actor AS a JOIN pora_events AS e ON e.workspace_id = a.workspace_id
  WHERE a.can_manage = 1 AND e.id = ?5 AND e.status = 'completed'
`

export function poraReportRepository(db: D1Database, identity: AccessIdentity, sessionHash: string, mandate: string) {
  const actor = [sessionHash, identity.subject, identity.email, mandate] as const
  const query = (sql: string) => db.prepare(poraActorScope + sql)
  const eventVisible = (id: string) => query('SELECT 1 ' + completedEvent).bind(...actor,id).first()

  return {
    async get(id: string): Promise<PoraReportView | null> {
      const row = await query(`
        SELECT r.status, r.version, r.results, r.evaluation, r.follow_up AS followUp,
          a.subject = author.subject AS isAuthor, a.role AS role,
          EXISTS(SELECT 1 FROM active_mandates WHERE id=r.author_mandate_id) AS authorActive
        FROM actor AS a JOIN pora_events AS e ON e.workspace_id = a.workspace_id
        LEFT JOIN pora_event_reports AS r ON r.workspace_id = e.workspace_id AND r.event_id = e.id
        LEFT JOIN mandates AS author ON author.id = r.author_mandate_id
        WHERE a.can_manage = 1 AND e.id = ?5 AND e.status = 'completed'
      `).bind(...actor,id).first<NonNullable<PoraReportView['report']> & { role:string; isAuthor:number | null; authorActive:number }>()
      if (!row) return null
      const { role, isAuthor, authorActive, ...report } = row
      return {
        report: report.status ? report : null,
        canEdit: role === 'assistant' && (!report.status || (report.status === 'draft' && (isAuthor === 1 || authorActive === 0))),
        canApprove: report.status === 'draft' && role === 'owner' && isAuthor === 0,
      }
    },

    async save(id: string, input: PoraReportDraft) {
      const values = [...actor,id,input.version,input.results,input.evaluation,input.followUp] as const
      const result = input.version === 0
        ? await query(`
            INSERT INTO pora_event_reports(workspace_id,event_id,results,evaluation,follow_up,author_mandate_id,updated_by,updated_at)
            SELECT a.workspace_id,e.id,?7,?8,?9,a.id,a.id,unixepoch() ${completedEvent}
            AND a.role = 'assistant' AND ?6 = 0 ON CONFLICT(workspace_id,event_id) DO NOTHING RETURNING event_id
          `).bind(...values).first()
        : await query(`
            UPDATE pora_event_reports AS r SET results=?7,evaluation=?8,follow_up=?9,
              author_mandate_id=?4,updated_by=?4,updated_at=unixepoch(),version=version+1
            WHERE r.event_id=?5 AND r.version=?6 AND r.status='draft' AND EXISTS (
              SELECT 1 ${completedEvent} AND r.workspace_id=a.workspace_id
                AND a.role='assistant' AND (a.subject=(SELECT subject FROM mandates WHERE id=r.author_mandate_id)
                  OR NOT EXISTS(SELECT 1 FROM active_mandates WHERE id=r.author_mandate_id))
            ) RETURNING event_id
          `).bind(...values).first()
      if (result) return 'saved'
      return await eventVisible(id) ? 'conflict' : 'not_found'
    },

    async approve(id: string, version: number) {
      const result = await query(`
        UPDATE pora_event_reports AS r SET status='final',updated_by=?4,updated_at=unixepoch(),version=version+1
        WHERE r.event_id=?5 AND r.version=?6 AND r.status='draft' AND EXISTS (
          SELECT 1 ${completedEvent} AND r.workspace_id=a.workspace_id AND a.role='owner'
            AND a.subject<>(SELECT subject FROM mandates WHERE id=r.author_mandate_id)
        ) RETURNING event_id
      `).bind(...actor,id,version).first()
      if (result) return 'saved'
      return await eventVisible(id) ? 'conflict' : 'not_found'
    },
  }
}
