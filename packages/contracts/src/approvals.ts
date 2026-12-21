import { z } from 'zod'
import { delegationId } from './delegation'
import { teamTaskCreate, teamTaskId } from './team'

const instant = z.iso.datetime({ precision: 3 })
const version = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
export const approvalId = z.uuid()
export const approvalStatus = z.enum(['pending', 'approved', 'rejected', 'withdrawn'])
export const approvalAction = z.enum(['approve', 'reject', 'withdraw'])
export const approvalPath = (mandate: string) => '/api/v1/approvals/' + encodeURIComponent(mandate)

export const approvalQuery = z.strictObject({
  beforeAt: instant.optional(), beforeId: approvalId.optional(),
}).refine(({ beforeAt, beforeId }) => (beforeAt === undefined) === (beforeId === undefined))

export const approvalCreate = z.strictObject({
  id: approvalId, title: z.string().trim().min(1).max(160), description: z.string().trim().min(1).max(2000),
})

export const approvalDecision = z.strictObject({
  version, action: approvalAction, note: z.string().trim().max(1000),
}).refine(({ action, note }) => action !== 'reject' || note.length > 0)

export const approvalsPage = z.object({
  canSubmit: z.boolean(),
  entries: z.array(approvalCreate.extend({
    source: z.literal('administrative'),
    requesterMandateId: delegationId,
    requesterEmail: z.email(),
    reviewerEmail: z.email(),
    status: approvalStatus,
    decisionNote: z.string(),
    createdAt: instant,
    updatedAt: instant,
    version,
    reviewAvailable: z.boolean(),
    allowedActions: z.array(approvalAction),
  })),
  next: z.object({ at: instant, id: approvalId }).nullable(),
})

export type ApprovalCreate = z.infer<typeof approvalCreate>
export type ApprovalDecision = z.infer<typeof approvalDecision>
export type ApprovalQuery = z.infer<typeof approvalQuery>
export type ApprovalsPage = z.infer<typeof approvalsPage>


const followUpSourceVersion=z.int().min(1).max(2_147_483_647)
export const approvalTaskFollowUpCommand=teamTaskCreate.omit({assigneeMandateId:true,description:true}).extend({
  sourceVersion:followUpSourceVersion,confirm:z.literal(true),
})
export const approvalTaskFollowUpStatus=z.discriminatedUnion('state',[
  z.strictObject({state:z.literal('ready'),sourceVersion:followUpSourceVersion}),
  z.strictObject({state:z.literal('created'),sourceVersion:followUpSourceVersion,taskId:teamTaskId.optional()}),
])
export const approvalTaskFollowUpPath=(mandate:string,id:string)=>approvalPath(mandate)+'/'+encodeURIComponent(id)+'/task-follow-up'
