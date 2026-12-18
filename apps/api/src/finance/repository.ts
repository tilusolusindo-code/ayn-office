import type { BudgetCreate, BudgetDecision, BudgetPage, BudgetScope, CashExport, FinanceBook, FinanceCreate, FinanceDecision, FinancePage } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import type { AccessIdentity } from '../access/identity'

export function financeScope(roles: 'ledger' | 'claims') {
  const rolesSql = roles==='ledger'?"'owner','treasurer'":"'owner','treasurer','assistant'"
  return `
  WITH actor AS (
    SELECT m.id, m.workspace_id, i.subject, m.role
    FROM sessions AS s JOIN identities AS i ON i.subject = s.subject
    JOIN active_mandates AS m ON m.subject = i.subject
    WHERE s.id_hash = ?1 AND i.subject = ?2 AND i.email = ?3 AND m.id = ?4
      AND s.revoked_at IS NULL AND s.expires_at > unixepoch()
      AND m.role IN (${rolesSql}) AND m.event_id IS NULL AND m.division_id IS NULL
  )
`
}
export const financeActorScope = financeScope('ledger')
const transitions = { approve: ['pending', 'approved'], reject: ['pending', 'rejected'], reconcile: ['approved', 'reconciled'] } as const
type Row = Omit<FinancePage['entries'][number], 'allowedActions'> & { own: number }

export function financeRepository(db: D1Database, identity: AccessIdentity, sessionHash: string, mandateId: string) {
  const actor = [sessionHash, identity.subject, identity.email, mandateId] as const
  const query = (sql: string) => db.prepare(financeActorScope + sql)
  const book = `SELECT a.* FROM actor AS a WHERE ?5 IS NULL OR EXISTS (
    SELECT 1 FROM pora_events AS e WHERE e.workspace_id = a.workspace_id AND e.id = ?5
  )`

  const ledgerBook = `(${book}) a WHERE (?6<>'personal' OR a.role='owner')`
  const ledgerMatch = `f.event_id IS ?5 AND f.book_kind=?6
    AND (f.book_kind<>'personal' OR (a.role='owner' AND f.personal_subject=a.subject))`

  const budgetBook = `(${book}) a WHERE
    (?6 IS NULL OR EXISTS (SELECT 1 FROM pora_programs p WHERE p.workspace_id=a.workspace_id AND p.id=?6))
    AND (?7 IS NULL OR EXISTS (SELECT 1 FROM access_divisions d WHERE d.workspace_id=a.workspace_id AND d.event_id=?5 AND d.id=?7))`
  const budgetArgs = (scope:BudgetScope) => [...actor,scope.eventId??null,scope.programId??null,scope.divisionId??null] as const
  const rowsInScope = `
    b.event_id IS ?5 AND b.program_id IS ?6 AND (?7 IS NULL OR b.division_id=?7)
  `

  return {
    async scopeOptions(eventId?:string,after?:string) {
      const args = [...actor,eventId??null,after??null] as const
      const [permission,result] = await db.batch([
        query(book).bind(...actor,eventId??null),
        query(eventId ? `SELECT d.id,d.name FROM (${book}) a JOIN access_divisions d ON d.workspace_id=a.workspace_id
          WHERE d.event_id=?5 AND (?6 IS NULL OR d.id>?6) ORDER BY d.id LIMIT 21`
          : `SELECT p.id,p.name FROM (${book}) a JOIN pora_programs p ON p.workspace_id=a.workspace_id
            WHERE (?6 IS NULL OR p.id>?6) ORDER BY p.id LIMIT 21`).bind(...args),
      ])
      if (!permission?.results.length || !result) return null
      const entries = result.results.slice(0,20) as {id:string;name:string}[]
      return {entries,next:result.results.length>20?entries[19]!.id:null}
    },

    async events(after?: string) {
      const [allowed, result] = await db.batch([
        query('SELECT 1 FROM actor').bind(...actor),
        query(`SELECT e.id,e.name FROM actor a JOIN pora_events e ON e.workspace_id=a.workspace_id
          WHERE (?5 IS NULL OR e.id>?5) ORDER BY e.id LIMIT 21`).bind(...actor, after ?? null),
      ])
      if (!allowed?.results.length || !result) return null
      const rows = result.results as { id: string; name: string }[]
      return { entries: rows.slice(0,20), next: rows.length > 20 ? rows[19]!.id : null }
    },

    async list(eventId?:string,after?:string,kind:FinanceBook='organization'):Promise<FinancePage|null> {
      const args = [...actor,eventId??null,kind] as const
      const [allowed,result,totals] = await db.batch([
        query(`SELECT 1 FROM ${ledgerBook}`).bind(...args),
        query(`
          SELECT f.id,f.event_id AS eventId,f.direction,f.amount_idr AS amountIdr,f.occurred_on AS occurredOn,
            f.memo,f.status,f.note,f.version,f.kind,f.book_kind AS book,f.paid_on AS paidOn,
            f.division_id AS divisionId,(submitter.subject=a.subject) AS own
          FROM actor a JOIN finance_entries f ON f.workspace_id=a.workspace_id
          JOIN mandates submitter ON submitter.id=f.submitted_by
          WHERE ${ledgerMatch} AND (?7 IS NULL OR f.id>?7) ORDER BY f.id LIMIT 21
        `).bind(...args,after??null),
        query(`
          SELECT CAST(COALESCE(SUM(CASE WHEN f.direction='income' THEN f.amount_idr END),0) AS TEXT) AS income,
            CAST(COALESCE(SUM(CASE WHEN f.direction='expense' THEN f.amount_idr END),0) AS TEXT) AS expense
          FROM actor a JOIN finance_posted_entries f ON f.workspace_id=a.workspace_id
          WHERE ${ledgerMatch}
        `).bind(...args),
      ])
      if (!allowed?.results.length || !result || !totals) return null
      const rows = result.results as unknown as Row[]
      const sums = totals.results[0] as Pick<FinancePage,'income'|'expense'>
      const entries = rows.slice(0,20).map(({own,...row}):FinancePage['entries'][number]=>({
        ...row,allowedActions:own||row.book==='personal'?[]:row.status==='pending'?['approve','reject']:row.status==='approved'?['reconcile']:[],
      }))
      return {entries,next:rows.length>20?entries[19]!.id:null,...sums}
    },

    async exportCash(input:CashExport) {
      const args = [...actor,input.eventId,input.book??'organization',input.start,input.end] as const
      const matching = `FROM actor a JOIN finance_posted_entries f ON f.workspace_id=a.workspace_id
        WHERE ${ledgerMatch} AND f.posting_date BETWEEN ?7 AND ?8`
      type ExportRow = Pick<Row,'id'|'occurredOn'|'direction'|'amountIdr'|'memo'|'status'|'note'>
      const [rows,audit] = await db.batch<ExportRow>([
        query(`SELECT f.id,f.posting_date AS occurredOn,f.direction,f.amount_idr AS amountIdr,f.memo,f.status,f.note
          ${matching} ORDER BY f.posting_date,f.id LIMIT 1001`).bind(...args),
        query(`INSERT INTO finance_export_audit(id,workspace_id,event_id,actor_mandate_id,start_date,end_date,row_count,occurred_at,book_kind)
          SELECT ?9,a.workspace_id,?5,a.id,?7,?8,(SELECT COUNT(*) FROM (SELECT 1 ${matching} LIMIT 1001)),unixepoch(),?6
          FROM ${ledgerBook} AND (SELECT COUNT(*) FROM (SELECT 1 ${matching} LIMIT 1001))<=1000`).bind(...args,crypto.randomUUID()),
      ])
      if (rows && rows.results.length>1000) return {status:'too_many'} as const
      if (!audit?.meta.changes || !rows) return {status:'not_found'} as const
      return {status:'ready',rows:rows.results} as const
    },

    async create(input:FinanceCreate) {
      const args=[...actor,input.eventId,input.book??'organization',input.id,input.direction,input.amountIdr,input.occurredOn,
        input.memo,input.divisionId??null] as const
      const inserted = await query(`
        INSERT INTO finance_entries(workspace_id,id,event_id,direction,amount_idr,occurred_on,memo,submitted_by,updated_by,updated_at,
          division_id,book_kind,personal_subject,status)
        SELECT a.workspace_id,?7,?5,?8,?9,?10,?11,a.id,a.id,unixepoch(),?12,?6,
          CASE WHEN ?6='personal' THEN a.subject END, CASE WHEN ?6='personal' THEN 'reconciled' ELSE 'pending' END
        FROM ${ledgerBook} AND (?12 IS NULL OR EXISTS (
          SELECT 1 FROM access_divisions d WHERE d.workspace_id=a.workspace_id AND d.event_id=?5 AND d.id=?12
        ))
        ON CONFLICT(workspace_id,id) DO NOTHING RETURNING id
      `).bind(...args).first()
      if (inserted) return 'created'
      const replay = await query(`
        SELECT 1 FROM actor a JOIN finance_entries f ON f.workspace_id=a.workspace_id
        WHERE ${ledgerMatch} AND f.id=?7 AND f.kind='general' AND f.submitted_by=a.id AND f.direction=?8
          AND f.amount_idr=?9 AND f.occurred_on=?10 AND f.memo=?11 AND f.division_id IS ?12
      `).bind(...args).first()
      return replay?'replayed':await query(`SELECT 1 FROM ${ledgerBook}`).bind(...args.slice(0,6)).first()?'conflict':'not_found'
    },

    async decide(id: string, input: FinanceDecision) {
      const [before, after] = transitions[input.action]
      const updated = await query(`
        UPDATE finance_entries SET status=?8,note=?9,paid_on=?10,version=version+1,updated_by=?4,updated_at=unixepoch()
        WHERE id=?5 AND version=?6 AND status=?7 AND book_kind<>'personal'
          AND ((kind='reimbursement' AND ?8='reconciled' AND ?10 BETWEEN occurred_on AND date('now'))
               OR ((kind='general' OR ?8<>'reconciled') AND ?10 IS NULL))
          AND EXISTS (
          SELECT 1 FROM actor a JOIN mandates submitter ON submitter.id=finance_entries.submitted_by
          WHERE a.workspace_id=finance_entries.workspace_id AND a.subject<>submitter.subject
        ) RETURNING id
      `).bind(...actor,id,input.version,before,after,input.note,input.paidOn ?? null).first()
      if (updated) return 'updated'
      const visible = await query(`SELECT 1 FROM actor a JOIN finance_entries f ON f.workspace_id=a.workspace_id WHERE f.id=?5
        AND (f.book_kind<>'personal' OR (a.role='owner' AND f.personal_subject=a.subject))`)
        .bind(...actor,id).first()
      return visible ? 'conflict' : 'not_found'
    },

    async budgets(scope:BudgetScope, after?:string):Promise<BudgetPage|null> {
      const args = budgetArgs(scope)
      const [allowed,result,totals] = await db.batch([
        query(`SELECT 1 FROM ${budgetBook}`).bind(...args),
        query(`SELECT b.id,b.event_id AS eventId,b.program_id AS programId,b.division_id AS divisionId,
          b.label,b.quantity,b.unit_price_idr AS unitPriceIdr,b.quantity*b.unit_price_idr AS totalIdr,b.status,b.note,b.version,
          (b.status='pending' AND submitter.subject<>a.subject) AS canReview
          FROM actor a JOIN finance_budget_lines b ON b.workspace_id=a.workspace_id
          JOIN mandates submitter ON submitter.id=b.submitted_by
          WHERE ${rowsInScope} AND (?8 IS NULL OR b.id>?8) ORDER BY b.id LIMIT 21`).bind(...args,after??null),
        query(`SELECT CAST(COALESCE((SELECT SUM(b.quantity*b.unit_price_idr) FROM finance_budget_lines b
            WHERE b.workspace_id=a.workspace_id AND ${rowsInScope} AND b.status='approved'),0) AS TEXT) AS approvedBudget,
          CAST(COALESCE((SELECT SUM(f.amount_idr) FROM finance_posted_entries f
            WHERE f.workspace_id=a.workspace_id AND f.book_kind='organization' AND f.direction='expense' AND (?7 IS NULL OR f.division_id=?7)
              AND ((?6 IS NULL AND f.event_id IS ?5) OR (?6 IS NOT NULL AND EXISTS (
                SELECT 1 FROM pora_events e WHERE e.workspace_id=f.workspace_id AND e.id=f.event_id AND e.program_id=?6
              )))),0) AS TEXT) AS actualExpense FROM actor a`).bind(...args),
      ])
      if (!allowed?.results.length || !result || !totals) return null
      type Line = Omit<BudgetPage['entries'][number],'canReview'> & {canReview:number}
      const rows = result.results as unknown as Line[]
      const entries = rows.slice(0,20).map((row)=>({...row,canReview:Boolean(row.canReview)}))
      return {entries,next:rows.length>20?entries[19]!.id:null,
        ...(totals.results[0] as Pick<BudgetPage,'approvedBudget'|'actualExpense'>)}
    },

    async createBudget(input:BudgetCreate) {
      const args = [...budgetArgs(input),input.id,input.label,input.quantity,input.unitPriceIdr] as const
      const inserted = await query(`INSERT INTO finance_budget_lines
        (workspace_id,id,event_id,program_id,division_id,label,quantity,unit_price_idr,submitted_by,updated_by,updated_at)
        SELECT a.workspace_id,?8,?5,?6,?7,?9,?10,?11,a.id,a.id,unixepoch() FROM ${budgetBook}
        ON CONFLICT(workspace_id,id) DO NOTHING RETURNING id`).bind(...args).first()
      if (inserted) return 'created'
      const replay = await query(`SELECT 1 FROM actor a JOIN finance_budget_lines b ON b.workspace_id=a.workspace_id
        WHERE b.id=?8 AND b.event_id IS ?5 AND b.program_id IS ?6 AND b.division_id IS ?7
          AND b.submitted_by=a.id AND b.label=?9 AND b.quantity=?10 AND b.unit_price_idr=?11`).bind(...args).first()
      return replay?'replayed':await query(`SELECT 1 FROM ${budgetBook}`).bind(...budgetArgs(input)).first()?'conflict':'not_found'
    },

    async exportBudget(scope:BudgetScope) {
      type ExportLine = Pick<BudgetPage['entries'][number],'id'|'label'|'quantity'|'unitPriceIdr'|'totalIdr'|'status'|'note'>
      const args = budgetArgs(scope)
      const matching = `FROM actor a JOIN finance_budget_lines b ON b.workspace_id=a.workspace_id WHERE ${rowsInScope}`
      const [rows,audit] = await db.batch<ExportLine>([
        query(`SELECT b.id,b.label,b.quantity,b.unit_price_idr AS unitPriceIdr,b.quantity*b.unit_price_idr AS totalIdr,b.status,b.note
          ${matching} ORDER BY b.id LIMIT 1001`).bind(...args),
        query(`INSERT INTO finance_budget_exports(id,workspace_id,event_id,program_id,division_id,actor_mandate_id,row_count,occurred_at)
          SELECT ?8,a.workspace_id,?5,?6,?7,a.id,(SELECT COUNT(*) FROM (SELECT 1 ${matching} LIMIT 1001)),unixepoch()
          FROM ${budgetBook} AND (SELECT COUNT(*) FROM (SELECT 1 ${matching} LIMIT 1001))<=1000`).bind(...args,crypto.randomUUID()),
      ])
      if (rows && rows.results.length>1000) return {status:'too_many'} as const
      if (!audit?.meta.changes || !rows) return {status:'not_found'} as const
      return {status:'ready',rows:rows.results} as const
    },

    async decideBudget(id: string, input: BudgetDecision) {
      const updated = await query(`UPDATE finance_budget_lines SET status=?7,note=?8,version=version+1,updated_by=?4,updated_at=unixepoch()
        WHERE id=?5 AND version=?6 AND status='pending' AND EXISTS (
          SELECT 1 FROM actor a JOIN mandates submitter ON submitter.id=finance_budget_lines.submitted_by
          WHERE a.workspace_id=finance_budget_lines.workspace_id AND a.subject<>submitter.subject
        ) RETURNING id`).bind(...actor,id,input.version,transitions[input.action][1],input.note).first()
      if (updated) return 'updated'
      const visible = await query('SELECT 1 FROM actor a JOIN finance_budget_lines b ON b.workspace_id=a.workspace_id WHERE b.id=?5')
        .bind(...actor,id).first()
      return visible ? 'conflict' : 'not_found'
    },
  }
}
