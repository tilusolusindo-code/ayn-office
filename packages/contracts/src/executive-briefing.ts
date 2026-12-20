import {z} from 'zod'
import {delegationId} from './delegation'

export const executiveBriefingQuery=z.strictObject({mandateId:delegationId})
const count=z.number().int().nonnegative()
const briefingShape={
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
}

const consistent=(value: {agenda:{scheduled:number;ongoing:number};tasks:{open:number;overdue:number;submitted:number}})=>
  value.agenda.ongoing<=value.agenda.scheduled&&value.tasks.overdue<=value.tasks.open&&value.tasks.submitted<=value.tasks.open

export const executiveBriefingResponse=z.strictObject({...briefingShape,synthetic:z.literal(true)}).refine(consistent)
export const executiveBriefingRuntimeResponse=z.strictObject({...briefingShape,synthetic:z.literal(false)}).refine(consistent)
export const executiveBriefingAnyResponse=z.union([executiveBriefingRuntimeResponse,executiveBriefingResponse])

export const executiveBriefingPath=(workspaceId:string)=>'/api/v1/workspaces/'+encodeURIComponent(workspaceId)+'/analytics/briefing'
