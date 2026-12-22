import type {BudgetCreate,BudgetDecision,BudgetPage,BudgetScope} from '@ayn/contracts'
import type {QueryClient} from '../access/postgres-delegation'

type Row=BudgetPage['entries'][number]
type Export=Pick<Row,'id'|'label'|'quantity'|'unitPriceIdr'|'totalIdr'|'status'|'note'>
type Param=string|number|null

const actor='WITH actor AS (SELECT * FROM ayn_office.staging_finance_actor())'
const selectedScope=`, book AS (
  SELECT a.* FROM actor a
  WHERE ($1::text IS NULL OR EXISTS(SELECT 1 FROM ayn_office.finance_event_options e WHERE e.workspace_id=a.workspace_id AND e.id=$1))
    AND ($2::text IS NULL OR EXISTS(SELECT 1 FROM ayn_office.finance_program_options p WHERE p.workspace_id=a.workspace_id AND p.id=$2))
    AND ($3::text IS NULL OR EXISTS(SELECT 1 FROM ayn_office.finance_division_options d
      WHERE d.workspace_id=a.workspace_id AND d.event_id=$1 AND d.id=$3))
)`
const matches=`b.workspace_id=a.workspace_id AND b.event_id IS NOT DISTINCT FROM $1::text
  AND b.program_id IS NOT DISTINCT FROM $2::text AND ($3::text IS NULL OR b.division_id=$3)`
const params=(scope:BudgetScope)=>[scope.eventId??null,scope.programId??null,scope.divisionId??null]

export function postgresBudgets(db:QueryClient) {
  const first=async <T>(sql:string,args:Param[]=[]) => (await db.query<T>(actor+sql,args)).rows[0]??null

  return {
    async scopeOptions(event?:string,after?:string) {
      const result=await first<{page:{id:string;name:string}[]}>(selectedScope+`
        , options AS (
          SELECT id,name FROM ayn_office.finance_division_options WHERE $1::text IS NOT NULL AND event_id=$1
          UNION ALL SELECT id,name FROM ayn_office.finance_program_options WHERE $1::text IS NULL
        ), page AS (
          SELECT id,name FROM options WHERE $4::text IS NULL OR id COLLATE "C">$4 ORDER BY id COLLATE "C" LIMIT 21
        )
        SELECT (SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY id COLLATE "C"),'[]') FROM page) AS page FROM book`,
        [event??null,null,null,after??null])
      return result?{entries:result.page.slice(0,20),next:result.page.length>20?result.page[19]!.id:null}:null
    },

    async budgets(scope:BudgetScope,after?:string):Promise<BudgetPage|null> {
      const result=await first<{page:Row[];approvedBudget:string;actualExpense:string}>(selectedScope+`
        , page AS (
          SELECT b.id,b.event_id AS "eventId",b.program_id AS "programId",b.division_id AS "divisionId",
            b.label,b.quantity,b.unit_price_idr AS "unitPriceIdr",b.quantity*b.unit_price_idr AS "totalIdr",
            b.status,b.note,b.version,(b.status='pending' AND m.subject<>a.subject) AS "canReview"
          FROM book a JOIN ayn_office.finance_budget_lines b ON ${matches}
          JOIN ayn_office.mandates m ON m.id=b.submitted_by
          WHERE $4::text IS NULL OR b.id COLLATE "C">$4 ORDER BY b.id COLLATE "C" LIMIT 21
        )
        SELECT (SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY id COLLATE "C"),'[]') FROM page) AS page,
          (SELECT coalesce(sum(b.quantity*b.unit_price_idr),0)::text FROM ayn_office.finance_budget_lines b
            WHERE ${matches} AND b.status='approved') AS "approvedBudget",
          (SELECT coalesce(sum(f.amount_idr),0)::text FROM ayn_office.finance_posted_entries f
            WHERE f.workspace_id=a.workspace_id AND f.book_kind='organization' AND f.direction='expense'
              AND ($3::text IS NULL OR f.division_id=$3) AND (
                ($2::text IS NULL AND f.event_id IS NOT DISTINCT FROM $1::text) OR
                ($2::text IS NOT NULL AND EXISTS(SELECT 1 FROM ayn_office.finance_event_options e
                  WHERE e.workspace_id=f.workspace_id AND e.id=f.event_id AND e.program_id=$2))
              )) AS "actualExpense"
        FROM book a`,[...params(scope),after??null])
      if (!result) return null
      const {page,...totals}=result
      return {entries:page.slice(0,20),next:page.length>20?page[19]!.id:null,...totals}
    },

    async createBudget(input:BudgetCreate) {
      const args=[...params(input),input.id,input.label,input.quantity,input.unitPriceIdr]
      if (await first(selectedScope+`
        INSERT INTO ayn_office.finance_budget_lines(workspace_id,id,event_id,program_id,division_id,label,quantity,
          unit_price_idr,submitted_by,updated_by,updated_at)
        SELECT a.workspace_id,$4,$1,$2,$3,$5,$6,$7,a.id,a.id,ayn_office.epoch_seconds() FROM book a
        ON CONFLICT(workspace_id,id) DO NOTHING RETURNING id`,args)) return 'created' as const
      if (await first(selectedScope+`
        SELECT 1 FROM book a JOIN ayn_office.finance_budget_lines b ON ${matches}
        WHERE b.id=$4 AND b.division_id IS NOT DISTINCT FROM $3::text AND b.submitted_by=a.id
          AND b.label=$5 AND b.quantity=$6 AND b.unit_price_idr=$7`,args)) return 'replayed' as const
      return await first(selectedScope+' SELECT 1 FROM book',params(input))?'conflict' as const:'not_found' as const
    },

    async decideBudget(id:string,input:BudgetDecision) {
      if (await first(`
        UPDATE ayn_office.finance_budget_lines b SET status=$3,note=$4,version=b.version+1,updated_by=a.id,
          updated_at=ayn_office.epoch_seconds()
        FROM actor a JOIN ayn_office.mandates submitter ON submitter.subject<>a.subject
        WHERE b.workspace_id=a.workspace_id AND b.submitted_by=submitter.id AND b.id=$1 AND b.version=$2 AND b.status='pending'
        RETURNING b.id`,[id,input.version,input.action==='approve'?'approved':'rejected',input.note])) return 'updated' as const
      return await first(`
        SELECT 1 FROM actor a JOIN ayn_office.finance_budget_lines b ON b.workspace_id=a.workspace_id WHERE b.id=$1`,[id])
        ?'conflict' as const:'not_found' as const
    },

    async exportBudget(scope:BudgetScope) {
      const result=await first<{page:Export[]}>(selectedScope+`
        , page AS MATERIALIZED (
          SELECT b.id,b.label,b.quantity,b.unit_price_idr AS "unitPriceIdr",b.quantity*b.unit_price_idr AS "totalIdr",b.status,b.note
          FROM book a JOIN ayn_office.finance_budget_lines b ON ${matches} ORDER BY b.id COLLATE "C" LIMIT 1001
        ), audit AS (
          INSERT INTO ayn_office.finance_budget_exports(id,workspace_id,event_id,program_id,division_id,actor_mandate_id,row_count,occurred_at)
          SELECT $4,a.workspace_id,$1,$2,$3,a.id,(SELECT count(*) FROM page),ayn_office.epoch_seconds()
          FROM book a WHERE (SELECT count(*) FROM page)<=1000
        )
        SELECT (SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY id COLLATE "C"),'[]') FROM page) AS page FROM book`,
      [...params(scope),crypto.randomUUID()])
      if (!result) return {status:'not_found'} as const
      if (result.page.length>1000) return {status:'too_many'} as const
      return {status:'ready',rows:result.page} as const
    },
  }
}
