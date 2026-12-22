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

const wib=new Intl.DateTimeFormat('en-CA',{
  timeZone:'Asia/Jakarta',calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit',
})
const consistent=(value: {businessDate:string;asOf:string;agenda:{scheduled:number;ongoing:number};tasks:{open:number;overdue:number;submitted:number}})=>{
  const instant=Date.parse(value.asOf)
  if(!Number.isFinite(instant))return false
  const parts=Object.fromEntries(wib.formatToParts(instant).map(({type,value:part})=>[type,part]))
  const day=(parts.year??'').padStart(4,'0')+'-'+parts.month+'-'+parts.day
  return value.businessDate===day&&value.agenda.ongoing<=value.agenda.scheduled
    &&value.tasks.overdue<=value.tasks.open&&value.tasks.submitted<=value.tasks.open
}

export const executiveBriefingResponse=z.strictObject({...briefingShape,synthetic:z.literal(true)}).refine(consistent)
export const executiveBriefingRuntimeResponse=z.strictObject({...briefingShape,synthetic:z.literal(false)}).refine(consistent)
export type ExecutiveBriefingRuntime=z.infer<typeof executiveBriefingRuntimeResponse>
export const executiveBriefingAnyResponse=z.union([executiveBriefingRuntimeResponse,executiveBriefingResponse])

export const executiveBriefingPath=(workspaceId:string)=>'/api/v1/workspaces/'+encodeURIComponent(workspaceId)+'/analytics/briefing'
