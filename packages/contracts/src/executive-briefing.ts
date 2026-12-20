import {z} from 'zod'
import {delegationId} from './delegation'

export const executiveBriefingQuery=z.strictObject({mandateId:delegationId})
const count=z.number().int().nonnegative()
export const executiveBriefingResponse=z.strictObject({
  synthetic:z.literal(true),
  timezone:z.literal('Asia/Jakarta'),
  asOf:z.iso.datetime(),
  businessDate:z.iso.date(),
  agenda:z.strictObject({
    coverage:z.literal('all_current_office_overlaps'),
    scheduled:count,ongoing:count,
  }),
  tasks:z.strictObject({
    coverage:z.literal('all_visible_assignment_rows'),
    open:count,overdue:count,submitted:count,
  }),
  approvals:z.strictObject({
    coverage:z.literal('all_current_actionable_reviews'),
    pendingReview:count,
  }),
}).refine(({agenda,tasks})=>agenda.ongoing<=agenda.scheduled&&
  tasks.overdue<=tasks.open&&tasks.submitted<=tasks.open)

export const executiveBriefingPath=(workspaceId:string)=>'/api/v1/workspaces/'+encodeURIComponent(workspaceId)+'/analytics/briefing'
