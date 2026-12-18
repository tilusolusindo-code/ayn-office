import type { ReimbursementCreate, ReimbursementPage } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import { financeScope } from './repository'

const actors = financeScope('claims')
const eligible = `SELECT a.* FROM actor a WHERE ?5 IS NULL OR EXISTS (
  SELECT 1 FROM pora_events e WHERE e.workspace_id=a.workspace_id AND e.id=?5 AND e.status<>'cancelled'
)`

export function reimbursementRepository(db:D1Database, actor:readonly [string,string,string,string]) {
  const query = (sql:string)=>db.prepare(actors+sql)
  return {
    async list(after?:string):Promise<ReimbursementPage|null> {
      const [permission,result] = await db.batch([
        query('SELECT 1 FROM actor').bind(...actor),
        query(`SELECT f.id,f.event_id AS eventId,e.name AS eventName,f.amount_idr AS amountIdr,
          f.occurred_on AS occurredOn,f.memo,f.status,f.note,f.paid_on AS paidOn
          FROM actor a JOIN finance_entries f ON f.workspace_id=a.workspace_id AND f.kind='reimbursement'
          JOIN mandates author ON author.id=f.submitted_by AND author.subject=a.subject
          LEFT JOIN pora_events e ON e.workspace_id=f.workspace_id AND e.id=f.event_id
          WHERE (?5 IS NULL OR f.id>?5) ORDER BY f.id LIMIT 21`).bind(...actor,after??null),
      ])
      if (!permission?.results.length || !result) return null
      const entries = result.results.slice(0,20) as ReimbursementPage['entries']
      return {entries,next:result.results.length>20?entries[19]!.id:null}
    },

    async events(after?:string) {
      const [permission,result] = await db.batch([
        query('SELECT 1 FROM actor').bind(...actor),
        query(`SELECT e.id,e.name FROM actor a JOIN pora_events e ON e.workspace_id=a.workspace_id
          WHERE e.status<>'cancelled' AND (?5 IS NULL OR e.id>?5) ORDER BY e.id LIMIT 21`).bind(...actor,after??null),
      ])
      if (!permission?.results.length || !result) return null
      const entries = result.results.slice(0,20) as {id:string;name:string}[]
      return {entries,next:result.results.length>20?entries[19]!.id:null}
    },

    async submit(input:ReimbursementCreate) {
      const args = [...actor,input.eventId,input.id,input.amountIdr,input.occurredOn,input.memo] as const
      const saved = await query(`INSERT INTO finance_entries(
        workspace_id,id,event_id,direction,amount_idr,occurred_on,memo,submitted_by,updated_by,updated_at,kind)
        SELECT a.workspace_id,?6,?5,'expense',?7,?8,?9,a.id,a.id,unixepoch(),'reimbursement'
        FROM (${eligible}) a WHERE 1 ON CONFLICT(workspace_id,id) DO NOTHING RETURNING id`).bind(...args).first()
      if (saved) return 'created'
      const replay = await query(`SELECT 1 FROM actor a JOIN finance_entries f ON f.workspace_id=a.workspace_id
        WHERE f.id=?6 AND f.kind='reimbursement' AND f.submitted_by=a.id AND f.event_id IS ?5
          AND f.amount_idr=?7 AND f.occurred_on=?8 AND f.memo=?9`).bind(...args).first()
      return replay?'replayed':await query(eligible).bind(...actor,input.eventId).first()?'conflict':'not_found'
    },
  }
}
