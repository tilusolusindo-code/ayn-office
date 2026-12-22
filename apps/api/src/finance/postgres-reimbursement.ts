import type {ReimbursementCreate,ReimbursementPage} from '@ayn/contracts'
import type {QueryClient} from '../access/postgres-delegation'

const actor='WITH actor AS (SELECT * FROM ayn_office.staging_claim_actor())'
const eligible=`, eligible AS (
  SELECT a.* FROM actor a WHERE $1::text IS NULL OR EXISTS(
    SELECT 1 FROM ayn_office.finance_claim_event_options e WHERE e.workspace_id=a.workspace_id
      AND e.id=$1 AND e.status<>'cancelled')
)`

export function postgresReimbursements(db:QueryClient) {
  const first=async <Row>(sql:string,params:(string|number|null)[])=>(await db.query<Row>(actor+sql,params)).rows[0]??null
  const page=<T extends {id:string}>(rows:T[])=>({entries:rows.slice(0,20),next:rows.length>20?rows[19]!.id:null})

  return {
    async list(after?:string):Promise<ReimbursementPage|null> {
      const row=await first<{entries:ReimbursementPage['entries']}>(`
        , entries AS (
          SELECT f.id,f.event_id AS "eventId",e.name AS "eventName",f.amount_idr AS "amountIdr",
            f.occurred_on::text AS "occurredOn",f.memo,f.status,f.note,f.paid_on::text AS "paidOn"
          FROM actor a JOIN ayn_office.finance_entries f ON f.workspace_id=a.workspace_id AND f.kind='reimbursement'
          JOIN ayn_office.mandates author ON author.id=f.submitted_by AND author.subject=a.subject
          LEFT JOIN ayn_office.finance_claim_event_options e ON e.workspace_id=f.workspace_id AND e.id=f.event_id
          WHERE $1::text IS NULL OR f.id COLLATE "C">$1 ORDER BY f.id COLLATE "C" LIMIT 21
        )
        SELECT (SELECT coalesce(jsonb_agg(to_jsonb(entries) ORDER BY id COLLATE "C"),'[]') FROM entries) AS entries FROM actor`,[after??null])
      return row?page(row.entries):null
    },

    async events(after?:string) {
      const row=await first<{entries:{id:string;name:string}[]}>(`
        , entries AS (
          SELECT e.id,e.name FROM ayn_office.finance_claim_event_options e WHERE e.status<>'cancelled'
            AND ($1::text IS NULL OR e.id COLLATE "C">$1) ORDER BY e.id COLLATE "C" LIMIT 21
        )
        SELECT (SELECT coalesce(jsonb_agg(to_jsonb(entries) ORDER BY id COLLATE "C"),'[]') FROM entries) AS entries FROM actor`,[after??null])
      return row?page(row.entries):null
    },

    async submit(input:ReimbursementCreate) {
      const params=[input.eventId,input.id,input.amountIdr,input.occurredOn,input.memo]
      if (await first(eligible+`
        INSERT INTO ayn_office.finance_entries(workspace_id,id,event_id,direction,amount_idr,occurred_on,memo,
          submitted_by,updated_by,updated_at,kind)
        SELECT a.workspace_id,$2,$1,'expense',$3,$4,$5,a.id,a.id,ayn_office.epoch_seconds(),'reimbursement'
        FROM eligible a ON CONFLICT(workspace_id,id) DO NOTHING RETURNING id`,params)) return 'created' as const
      if (await first(`SELECT 1 FROM actor a JOIN ayn_office.finance_entries f ON f.workspace_id=a.workspace_id
        WHERE f.id=$2 AND f.kind='reimbursement' AND f.submitted_by=a.id AND f.event_id IS NOT DISTINCT FROM $1::text
          AND f.amount_idr=$3 AND f.occurred_on=$4 AND f.memo=$5`,params)) return 'replayed' as const
      return await first(eligible+'SELECT 1 FROM eligible',[input.eventId])?'conflict' as const:'not_found' as const
    },
  }
}
