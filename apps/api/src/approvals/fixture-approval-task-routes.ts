import {approvalTaskFollowUpRoutes} from './approval-task-follow-up-routes'
import type {AccessVerifier} from '../access/auth'
import type {TransactionClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'

/** Disposable rehearsal. The caller applies its native request transaction scope. */
export function fixtureApprovalTaskRoutes(verify:AccessVerifier,db:(env:WorkerBindings,mandate:string)=>TransactionClient) {
  return approvalTaskFollowUpRoutes(verify,db,()=>true,{suffix:'fixture-task-follow-up',receiptTable:'ayn_workflow_rehearsal.approval_task_receipts',
    workspacePattern:'^fixture-[a-z0-9-]{1,60}$',allowRead:false})
}
