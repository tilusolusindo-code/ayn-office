import {approvalId,delegationId,teamTaskCreate} from '@ayn/contracts'
import {Hono} from 'hono'
import {bodyLimit} from 'hono/body-limit'
import {z} from 'zod'
import {accessIdentityAuth,sameOrigin} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {TransactionClient} from '../access/postgres-delegation'
import {hashToken} from '../access/repository'
import type {WorkerBindings} from '../env'

const command=teamTaskCreate.omit({assigneeMandateId:true,description:true}).extend({
  sourceVersion:z.number().int().min(1).max(2_147_483_647),
  confirm:z.literal(true),
})
const path='/api/v1/approvals/:mandateId/:approvalId/fixture-task-follow-up'

/** Never mounted by a deployable Worker. The caller must apply native request scope in its transaction. */
export function fixtureApprovalTaskRoutes(verify:AccessVerifier,db:(env:WorkerBindings,mandate:string)=>TransactionClient) {
  const router=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  router.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,{'Cache-Control':'no-store'}))
  router.post(path,bodyLimit({maxSize:4000,onError:c=>c.json({error:{code:'invalid_request'}},413)}),async c=>{
    c.header('Cache-Control','no-store')
    if(c.env.APP_MODE!=='development')return c.json({error:{code:'not_found'}},404)
    if(!sameOrigin(c))return c.json({error:{code:'forbidden'}},403)
    const actor=await session(c)
    if(!actor)return c.json({error:{code:'unauthorized'}},401)
    const mandate=delegationId.safeParse(c.req.param('mandateId'))
    const approval=approvalId.safeParse(c.req.param('approvalId'))
    const input=command.safeParse(await c.req.json().catch(()=>null))
    if(!mandate.success||!approval.success||!input.success||
      c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()!=='application/json'||
      new URL(c.req.url).searchParams.size)return c.json({error:{code:'invalid_request'}},400)
    const {id,title,dueAt,sourceVersion}=input.data
    const due=Math.floor(Date.parse(dueAt)/1000)
    const digest=await hashToken(JSON.stringify([approval.data,sourceVersion,id,title,dueAt]))
    const result=await db(c.env,mandate.data).transaction(async tx=>{
      // Match native approval-decision serialization; task insert and receipt commit together.
      const locked=await tx.query(`SELECT w.id FROM ayn_office.staging_actor() a JOIN ayn_office.workspaces w
        ON w.id=a.workspace_id JOIN ayn_office.identities i ON i.subject=a.subject
        JOIN ayn_office.sessions s ON s.subject=i.subject
        WHERE a.id=$1 AND s.id_hash=$2 AND i.subject=$3 AND i.email=$4 AND s.revoked_at IS NULL
          AND s.expires_at>ayn_office.epoch_seconds() AND a.workspace_id ~ '^fixture-[a-z0-9-]{1,60}$' FOR UPDATE OF w`,
      [mandate.data,actor.idHash,actor.identity.subject,actor.identity.email])
      if(!locked.rows.length)return 'not_found'
      const source=(await tx.query<{assignee:string;version:number;status:string}>(`
        SELECT p.requester_mandate_id as assignee,p.version,p.status
        FROM ayn_office.approval_requests p JOIN ayn_office.active_approval_routes r
          ON r.requester_id=p.requester_mandate_id AND r.reviewer_id=p.reviewer_mandate_id
        WHERE p.id=$1 AND p.reviewer_mandate_id=$2
          AND ayn_office.staging_team_access(p.requester_mandate_id,true,true)`,[approval.data,mandate.data])).rows[0]
      if(!source)return 'not_found'
      if(source.status!=='approved'||source.version!==sourceVersion)return 'conflict'
      const existing=(await tx.query<{task_id:string;payload_digest:string}>(`SELECT task_id,payload_digest
        FROM ayn_workflow_rehearsal.approval_task_receipts WHERE approval_id=$1`,[approval.data])).rows[0]
      if(existing)return existing.task_id===id&&existing.payload_digest===digest?'replayed':'conflict'
      const task=await tx.query(`INSERT INTO ayn_office.team_tasks(id,assignee_mandate_id,created_by_mandate_id,
          updated_by_mandate_id,title,description,due_at,created_at)
        SELECT $1,m.id,$2,$2,$3,'',$4,ayn_office.epoch_seconds()
        FROM ayn_office.active_mandates m
        WHERE m.id=$5 AND $4>ayn_office.epoch_seconds() AND $4<=m.expires_at
        ON CONFLICT(id) DO NOTHING RETURNING id`,[id,mandate.data,title,due,source.assignee])
      if(!task.rows.length)return 'conflict'
      await tx.query(`INSERT INTO ayn_workflow_rehearsal.approval_task_receipts
        VALUES ($1,$2,$3,$4,$5,ayn_office.epoch_seconds())`,[approval.data,id,mandate.data,sourceVersion,digest])
      return 'created'
    })
    if(result==='created'||result==='replayed')return c.json({id},result==='created'?201:200)
    return c.json({error:{code:result}},result==='conflict'?409:404)
  })
  return router
}
