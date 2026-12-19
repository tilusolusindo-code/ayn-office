import type {ApprovalCreate,ApprovalDecision,ApprovalQuery,ApprovalsPage} from '@ayn/contracts'
import type {AccessIdentity} from '../access/identity'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import {postgresMandateActor} from '../access/postgres-mandate-actor'

const size=20
const utc=(seconds:number)=>new Date(seconds*1000).toISOString()
const now='ayn_office.epoch_seconds()'
type Entry=ApprovalsPage['entries'][number]
type Row=Omit<Entry,'createdAt'|'updatedAt'|'allowedActions'|'reviewAvailable'>&{created_at:number;updated_at:number;available:boolean}
type Param=string|number|null

const visible=`
  , visible AS (
    SELECT r.* FROM actor a JOIN ayn_office.approval_requests r ON r.requester_mandate_id=a.id
    UNION ALL
    SELECT r.* FROM actor a JOIN ayn_office.approval_requests r ON r.reviewer_mandate_id=a.id
    JOIN ayn_office.active_approval_routes route ON route.requester_id=r.requester_mandate_id AND route.reviewer_id=a.id
  )`

export function postgresApprovals(db:QueryClient & TransactionClient,identity:AccessIdentity,hash:string,mandate:string) {
  const actor=[hash,identity.subject,identity.email,mandate]
  const first=async <Row>(statement:string,args:Param[]=[],client:QueryClient=db)=>(
    await client.query<Row>(postgresMandateActor+statement,[...actor,...args])).rows[0]??null
  const mutate=<T>(operation:(tx:QueryClient)=>Promise<T>)=>db.transaction(async tx=>{
    const authorized=await first('SELECT w.id FROM actor a JOIN ayn_office.workspaces w ON w.id=a.workspace_id FOR UPDATE OF w',[],tx)
    return authorized?operation(tx):'not_found' as const
  })
  return {
    async list(cursor:ApprovalQuery):Promise<ApprovalsPage|null> {
      const row=await first<{can_submit:boolean;page:Row[]}>(visible+`
        , page AS (
          SELECT r.id,r.source,r.title,r.description,r.status,r.version,r.decision_note AS "decisionNote",
            rm.id AS "requesterMandateId",requester.email AS "requesterEmail",reviewer.email AS "reviewerEmail",
            r.created_at,r.updated_at,route.reviewer_id IS NOT NULL AS available
          FROM visible r
          JOIN ayn_office.mandates rm ON rm.id=r.requester_mandate_id JOIN ayn_office.identities requester ON requester.subject=rm.subject
          JOIN ayn_office.mandates vm ON vm.id=r.reviewer_mandate_id JOIN ayn_office.identities reviewer ON reviewer.subject=vm.subject
          LEFT JOIN ayn_office.active_approval_routes route ON route.requester_id=rm.id AND route.reviewer_id=vm.id
          WHERE $5::numeric IS NULL OR (r.created_at,r.id COLLATE "C")<($5::numeric,$6::text)
          ORDER BY r.created_at DESC,r.id COLLATE "C" DESC LIMIT $7
        )
        SELECT EXISTS(SELECT 1 FROM ayn_office.active_approval_routes WHERE requester_id=a.id) AS can_submit,
          (SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY created_at DESC,id COLLATE "C" DESC),'[]') FROM page) AS page
        FROM actor a`,[cursor.beforeAt?Date.parse(cursor.beforeAt)/1000:null,cursor.beforeId??null,size+1])
      if (!row) return null
      const entries=row.page.slice(0,size).map(({created_at,updated_at,available,...values}):Entry=>({
        ...values,createdAt:utc(created_at),updatedAt:utc(updated_at),reviewAvailable:available,
        allowedActions:values.status!=='pending'?[]:values.requesterMandateId===mandate?['withdraw']:available?['approve','reject']:[],
      }))
      const last=row.page.length>size?entries.at(-1):undefined
      return {canSubmit:row.can_submit,entries,next:last?{at:last.createdAt,id:last.id}:null}
    },

    create(input:ApprovalCreate) {
      return mutate(async tx=>{
        const params=[input.id,input.title,input.description]
        const inserted=await first(`
          INSERT INTO ayn_office.approval_requests(id,requester_mandate_id,reviewer_mandate_id,title,description,
            updated_by_mandate_id,created_at,updated_at)
          SELECT $5,a.id,route.reviewer_id,$6,$7,a.id,${now},${now}
          FROM actor a JOIN ayn_office.active_approval_routes route ON route.requester_id=a.id
          ON CONFLICT(id) DO NOTHING RETURNING id`,params,tx)
        if (inserted) return 'created' as const
        const replay=await first(`
          SELECT 1 FROM actor a JOIN ayn_office.approval_requests r ON r.requester_mandate_id=a.id
          WHERE r.id=$5 AND r.title=$6 AND r.description=$7`,params,tx)
        if (replay) return 'replayed' as const
        return await first('SELECT 1 FROM actor',[],tx)?'conflict' as const:'not_found' as const
      })
    },

    decide(id:string,input:ApprovalDecision) {
      return mutate(async tx=>{
        const status=input.action==='approve'?'approved':input.action==='reject'?'rejected':'withdrawn'
        const updated=await first(`
          UPDATE ayn_office.approval_requests r
          SET status=$7,decision_note=$8,version=r.version+1,updated_by_mandate_id=$4,updated_at=${now}
          WHERE r.id=$5 AND r.version=$6 AND r.status='pending' AND EXISTS (
            SELECT 1 FROM actor a WHERE ($7='withdrawn' AND a.id=r.requester_mandate_id)
            OR ($7 IN ('approved','rejected') AND a.id=r.reviewer_mandate_id AND EXISTS (
              SELECT 1 FROM ayn_office.active_approval_routes route
              WHERE route.requester_id=r.requester_mandate_id AND route.reviewer_id=a.id)))
          RETURNING id`,[id,input.version,status,input.note],tx)
        if (updated) return 'updated' as const
        return await first(visible+' SELECT 1 FROM visible WHERE id=$5',[id],tx)?'conflict' as const:'not_found' as const
      })
    },
  }
}
