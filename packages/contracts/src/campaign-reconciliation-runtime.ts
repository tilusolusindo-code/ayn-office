import {z} from 'zod'
import {runtimeCampaignId} from './campaign-runtime'

const kind=z.enum(['activity','visit'])
const date=z.iso.date()
const instant=z.iso.datetime({precision:3})
const count=z.int().min(0)
const period=z.strictObject({from:date,toExclusive:date}).refine(({from,toExclusive})=>{
  const days=(Date.parse(toExclusive)-Date.parse(from))/86_400_000
  return days>=1&&days<=92
})
export const runtimeCampaignReconciliationQuery=period.safeExtend({
  kind:kind.optional(),entryId:runtimeCampaignId.optional(),
})
export const runtimeCampaignReconciliationResponse=z.strictObject({
  campaignId:runtimeCampaignId,timezone:z.literal('Asia/Jakarta'),basis:z.literal('planned_start'),
  scope:z.literal('current_matching_register_entries'),observedAt:instant,period,
  dataQuality:z.enum(['classified','inconsistent_sources']),
  counts:z.strictObject({scheduled:count,open:count,completed:count,cancelled:count,inconsistent:count})
    .refine(c=>c.scheduled===c.open+c.completed+c.cancelled+c.inconsistent),
  source:z.strictObject({
    entryId:runtimeCampaignId,kind,state:z.enum(['open','completed','cancelled','inconsistent']),
    plannedAt:instant,plannedEndsAt:instant,actualAt:instant.nullable(),
  }).refine(s=>s.plannedAt<s.plannedEndsAt&&(s.state==='completed')===(s.actualAt!==null)).nullable(),
}).refine(r=>(r.counts.inconsistent===0)===(r.dataQuality==='classified'))
export const runtimeCampaignReconciliationPath=(workspace:string,mandate:string,campaign:string)=>
  '/api/v1/workspaces/'+encodeURIComponent(workspace)+'/mandates/'+encodeURIComponent(mandate)+
    '/campaigns/'+encodeURIComponent(campaign)+'/reconciliation'
