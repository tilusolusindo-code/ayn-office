import type {CashExport,FinanceBook,FinanceCreate,FinanceDecision,FinancePage} from '@ayn/contracts'
import type {QueryClient} from '../access/postgres-delegation'

type Entry=FinancePage['entries'][number]
type Row=Omit<Entry,'allowedActions'>&{own:boolean}
type ExportRow=Pick<Row,'id'|'occurredOn'|'direction'|'amountIdr'|'memo'|'status'|'note'>
type Param=string|number|null

const actor='WITH actor AS (SELECT * FROM ayn_office.staging_finance_actor())'
const selectedBook=`, book AS (
  SELECT a.* FROM actor a WHERE ($1::text IS NULL OR EXISTS(
    SELECT 1 FROM ayn_office.finance_event_options e WHERE e.workspace_id=a.workspace_id AND e.id=$1))
  AND ($2::text<>'personal' OR a.role='owner')
)`
const matches='f.event_id IS NOT DISTINCT FROM $1::text AND f.book_kind=$2 AND f.workspace_id=a.workspace_id'
const transitions={approve:['pending','approved'],reject:['pending','rejected'],reconcile:['approved','reconciled']} as const

export function postgresCash(db:QueryClient) {
  const first=async <T>(statement:string,params:Param[]=[]) => (await db.query<T>(actor+statement,params)).rows[0]??null

  return {
    async events(after?:string) {
      const result=await first<{page:{id:string;name:string}[]}>(`
        , page AS (
          SELECT e.id,e.name FROM ayn_office.finance_event_options e WHERE $1::text IS NULL OR e.id COLLATE "C">$1
          ORDER BY e.id COLLATE "C" LIMIT 21)
        SELECT (SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY id COLLATE "C"),'[]') FROM page) AS page FROM actor`,[after??null])
      return result?{entries:result.page.slice(0,20),next:result.page.length>20?result.page[19]!.id:null}:null
    },

    async list(event?:string,after?:string,kind:FinanceBook='organization'):Promise<FinancePage|null> {
      const result=await first<{page:Row[];income:string;expense:string}>(selectedBook+`
        , page AS (
          SELECT f.id,f.event_id AS "eventId",f.direction,f.amount_idr AS "amountIdr",f.occurred_on::text AS "occurredOn",
            f.memo,f.status,f.note,f.version,f.kind,f.book_kind AS book,f.paid_on::text AS "paidOn",f.division_id AS "divisionId",
            m.subject=a.subject AS own
          FROM book a JOIN ayn_office.finance_entries f ON ${matches} JOIN ayn_office.mandates m ON m.id=f.submitted_by
          WHERE $3::text IS NULL OR f.id COLLATE "C">$3 ORDER BY f.id COLLATE "C" LIMIT 21
        ), totals AS (
          SELECT COALESCE(sum(f.amount_idr) FILTER(WHERE f.direction='income'),0)::text AS income,
            COALESCE(sum(f.amount_idr) FILTER(WHERE f.direction='expense'),0)::text AS expense
          FROM book a JOIN ayn_office.finance_posted_entries f ON ${matches}
        )
        SELECT (SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY id COLLATE "C"),'[]') FROM page) AS page,
          totals.income,totals.expense FROM book CROSS JOIN totals`,[event??null,kind,after??null])
      if (!result) return null
      const entries=result.page.slice(0,20).map(({own,...row}):Entry=>({
        ...row,allowedActions:own||row.book==='personal'?[]:row.status==='pending'?['approve','reject']:row.status==='approved'?['reconcile']:[],
      }))
      return {entries,next:result.page.length>20?entries.at(-1)!.id:null,income:result.income,expense:result.expense}
    },

    async create(input:FinanceCreate) {
      const kind=input.book??'organization'
      const params=[input.eventId,kind,input.id,input.direction,input.amountIdr,input.occurredOn,input.memo,input.divisionId??null]
      if (await first(selectedBook+`
        INSERT INTO ayn_office.finance_entries(workspace_id,id,event_id,direction,amount_idr,occurred_on,memo,
          submitted_by,updated_by,updated_at,division_id,book_kind,personal_subject,status)
        SELECT a.workspace_id,$3,$1,$4,$5,$6,$7,a.id,a.id,ayn_office.epoch_seconds(),$8,$2,
          CASE WHEN $2='personal' THEN a.subject END,CASE WHEN $2='personal' THEN 'reconciled' ELSE 'pending' END
        FROM book a WHERE $8::text IS NULL OR EXISTS(SELECT 1 FROM ayn_office.finance_division_options d
          WHERE d.workspace_id=a.workspace_id AND d.event_id=$1 AND d.id=$8)
        ON CONFLICT(workspace_id,id) DO NOTHING RETURNING id`,params)) return 'created' as const
      if (await first(selectedBook+`
        SELECT 1 FROM book a JOIN ayn_office.finance_entries f ON ${matches} WHERE f.id=$3
          AND f.kind='general' AND f.submitted_by=a.id AND f.direction=$4 AND f.amount_idr=$5
          AND f.occurred_on=$6::date AND f.memo=$7 AND f.division_id IS NOT DISTINCT FROM $8::text`,params)) return 'replayed' as const
      return await first(selectedBook+' SELECT 1 FROM book',params.slice(0,2))?'conflict' as const:'not_found' as const
    },

    async decide(id:string,input:FinanceDecision) {
      const [before,after]=transitions[input.action]
      if (await first(`
        UPDATE ayn_office.finance_entries f SET status=$4,note=$5,paid_on=$6,version=f.version+1,
          updated_by=a.id,updated_at=ayn_office.epoch_seconds()
        FROM actor a JOIN ayn_office.mandates submitter ON submitter.subject<>a.subject
        WHERE f.workspace_id=a.workspace_id AND f.submitted_by=submitter.id AND f.id=$1 AND f.version=$2
          AND f.status=$3 AND f.book_kind<>'personal'
          AND ((f.kind='reimbursement' AND $4='reconciled' AND $6 BETWEEN f.occurred_on AND (now() AT TIME ZONE 'UTC')::date)
            OR ((f.kind='general' OR $4<>'reconciled') AND $6 IS NULL)) RETURNING f.id`,
      [id,input.version,before,after,input.note,input.paidOn??null])) return 'updated' as const
      return await first(`SELECT 1 FROM actor a JOIN ayn_office.finance_entries f ON f.workspace_id=a.workspace_id WHERE f.id=$1`,[id])
        ?'conflict' as const:'not_found' as const
    },

    async exportCash(input:CashExport) {
      const result=await first<{page:ExportRow[]}>(selectedBook+`
        , page AS MATERIALIZED (
          SELECT f.id,f.posting_date::text AS "occurredOn",f.direction,f.amount_idr AS "amountIdr",f.memo,f.status,f.note
          FROM book a JOIN ayn_office.finance_posted_entries f ON ${matches}
          WHERE f.posting_date BETWEEN $3::date AND $4::date ORDER BY f.posting_date,f.id COLLATE "C" LIMIT 1001
        ), audit AS (
          INSERT INTO ayn_office.finance_export_audit(id,workspace_id,event_id,actor_mandate_id,start_date,end_date,row_count,occurred_at,book_kind)
          SELECT $5,a.workspace_id,$1,a.id,$3,$4,(SELECT count(*) FROM page),ayn_office.epoch_seconds(),$2
          FROM book a WHERE (SELECT count(*) FROM page)<=1000
        )
        SELECT (SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY "occurredOn",id COLLATE "C"),'[]') FROM page) AS page
        FROM book`,[input.eventId,input.book??'organization',input.start,input.end,crypto.randomUUID()])
      if (!result) return {status:'not_found'} as const
      if (result.page.length>1000) return {status:'too_many'} as const
      return {status:'ready',rows:result.page} as const
    },
  }
}
