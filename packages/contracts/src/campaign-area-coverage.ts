import { z } from 'zod'
import { runtimeCampaignId } from './campaign-runtime'

const kind=z.enum(['activity','visit'])
const period=z.strictObject({from:z.iso.date(),toExclusive:z.iso.date()}).refine(value=>{
  const days=(Date.parse(value.toExclusive)-Date.parse(value.from))/86_400_000
  return days>=1&&days<=32
})
const count=z.int().min(0)
const cell=z.strictObject({area:z.enum(['north','south']),count:count.nullable()})
export const runtimeCampaignAreaCoverageQuery=period.safeExtend({kind:kind.optional()})
export const runtimeCampaignAreaCoverage=z.strictObject({
  campaignId:runtimeCampaignId,
  timezone:z.literal('Asia/Jakarta'),
  basis:z.literal('completed_entries_by_planned_start'),
  metric:z.literal('current_linked_campaign_activity'),
  source:z.literal('explicit_current_office_agenda_catalog'),
  locationCatalog:z.literal('synthetic'),
  observedAt:z.iso.datetime({precision:3}),
  period,
  kind:kind.nullable(),
  state:z.enum(['current_links_complete','partially_attributable','no_attributable_links','no_completed_entries',
    'location_scope_unavailable','register_evidence_inconsistent']),
  completedEntries:count,
  attributedEntries:count.nullable(),
  unattributedEntries:count.nullable(),
  sharedSourceEntries:count.nullable(),
  cells:z.tuple([cell,cell]).nullable(),
  limitations:z.tuple([z.literal('current_mutable_agenda_location_not_historical_proof'),
    z.literal('no_inference_from_tasks_or_pora'),z.literal('not_verified_visits_or_electoral_metrics')]),
}).refine(result=>{
  const {state,completedEntries,attributedEntries,unattributedEntries,sharedSourceEntries,cells}=result
  if(state==='location_scope_unavailable'||state==='register_evidence_inconsistent')
    return attributedEntries===null&&unattributedEntries===null&&sharedSourceEntries===null&&cells===null
  if(attributedEntries===null||unattributedEntries===null||sharedSourceEntries===null||
    attributedEntries+unattributedEntries!==completedEntries||sharedSourceEntries>unattributedEntries)return false
  if(state==='no_completed_entries')return completedEntries===0&&cells===null
  if(state==='no_attributable_links')return completedEntries>0&&attributedEntries===0&&cells===null
  if(!cells||cells[0].area!=='north'||cells[1].area!=='south'||attributedEntries===0||
    cells.reduce((sum,c)=>sum+(c.count??0),0)!==attributedEntries)return false
  return state==='current_links_complete'
    ?unattributedEntries===0&&cells.every(x=>x.count!==null)
    :unattributedEntries>0&&cells.every(x=>x.count===null||x.count>0)
})
