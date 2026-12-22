import { z } from 'zod'
import { runtimeCampaignId } from './campaign-runtime'

const kind=z.enum(['activity','visit'])
const period=z.strictObject({from:z.iso.date(),toExclusive:z.iso.date()}).refine(value=>{
  const days=(Date.parse(value.toExclusive)-Date.parse(value.from))/86_400_000
  return days>=1&&days<=32
})
const count=z.int().min(0)
const cell=z.strictObject({area:z.enum(['north','south']),count:count.nullable()})
const comparisonArea=z.strictObject({
  area:z.enum(['north','south']),plannedEntries:count.min(1),completedEntries:count,
}).refine(value=>value.completedEntries<=value.plannedEntries)
const comparisonBasis={
  metric:z.literal('completed_register_entries_by_current_planned_area'),
  eligiblePlanEntries:count,mappedPlanEntries:count,unmappedPlanEntries:count,sharedPlanEntries:count,
}
const runtimePlannedAreaComparison=z.discriminatedUnion('status',[
  z.strictObject({...comparisonBasis,status:z.literal('known'),plannedAreas:count.min(1).max(2),
    areasWithCompletion:count.max(2),areasWithoutCompletion:count.max(2),areas:z.array(comparisonArea).min(1).max(2)}),
  z.strictObject({...comparisonBasis,status:z.literal('incomplete'),
    plannedAreas:z.null(),areasWithCompletion:z.null(),areasWithoutCompletion:z.null(),areas:z.null()}),
  z.strictObject({...comparisonBasis,status:z.literal('no_eligible_plans'),
    plannedAreas:z.null(),areasWithCompletion:z.null(),areasWithoutCompletion:z.null(),areas:z.null()}),
]).refine(value=>{
  if(value.mappedPlanEntries+value.unmappedPlanEntries+value.sharedPlanEntries!==value.eligiblePlanEntries)return false
  if(value.status==='no_eligible_plans')return value.eligiblePlanEntries===0
  if(value.status==='incomplete')return value.unmappedPlanEntries+value.sharedPlanEntries>0
  return value.areas.length===value.plannedAreas&&new Set(value.areas.map(x=>x.area)).size===value.plannedAreas&&
    value.areas.reduce((sum,x)=>sum+x.plannedEntries,0)===value.mappedPlanEntries&&
    value.mappedPlanEntries===value.eligiblePlanEntries&&
    value.areasWithCompletion===value.areas.filter(x=>x.completedEntries>0).length&&
    value.areasWithCompletion+value.areasWithoutCompletion===value.plannedAreas
})
const coverageEvidence=z.strictObject({
  plannedStart:z.strictObject({
    basis:z.literal('planned_start_wib'),scheduled:count,open:count,completed:count,cancelled:count,inconsistent:count,
  }).refine(p=>p.scheduled===p.open+p.completed+p.cancelled+p.inconsistent),
  actualOccurrence:z.strictObject({
    basis:z.literal('recorded_completion_actual_wib'),completedEntries:count,
    fromPlansOutsidePeriod:count,inconsistentEntries:count,
  }).refine(a=>a.fromPlansOutsidePeriod<=a.completedEntries),
  verifiedVisits:z.strictObject({basis:z.literal('no_independent_visit_evidence'),entries:z.null()}),
})
export const runtimeCampaignAreaCoverageQuery=period.safeExtend({kind:kind.optional(),
  includePlanComparison:z.literal('yes').optional(),includeRegisterEvidence:z.literal('yes').optional()})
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
  plannedAreaComparison:runtimePlannedAreaComparison.nullable().optional(),
  registerEvidence:coverageEvidence.nullable().optional(),
  limitations:z.tuple([z.literal('current_mutable_agenda_location_not_historical_proof'),
    z.literal('no_inference_from_tasks_or_pora'),z.literal('not_verified_visits_or_electoral_metrics')]),
}).refine(result=>{
  const {state,completedEntries,attributedEntries,unattributedEntries,sharedSourceEntries,cells}=result
  const comparison=result.plannedAreaComparison
  const planned=result.registerEvidence?.plannedStart
  if(planned&&(state==='location_scope_unavailable'||planned.completed!==completedEntries||
    (comparison&&comparison.eligiblePlanEntries!==planned.open+planned.completed)))return false
  if(comparison&&(comparison.eligiblePlanEntries<completedEntries||
    (comparison.status==='known'&&comparison.areas.reduce((sum,x)=>sum+x.completedEntries,0)!==completedEntries)))return false
  if(state==='location_scope_unavailable'||state==='register_evidence_inconsistent')
    return !comparison&&attributedEntries===null&&unattributedEntries===null&&sharedSourceEntries===null&&cells===null
  if(attributedEntries===null||unattributedEntries===null||sharedSourceEntries===null||
    attributedEntries+unattributedEntries!==completedEntries||sharedSourceEntries>unattributedEntries)return false
  if(state==='no_completed_entries')return completedEntries===0&&cells===null
  if(state==='no_attributable_links')return completedEntries>0&&attributedEntries===0&&cells===null
  if(!cells||cells[0].area!=='north'||cells[1].area!=='south'||attributedEntries===0||
    cells.reduce((sum,c)=>sum+(c.count??0),0)!==attributedEntries)return false
  if(state==='current_links_complete'){
    if(unattributedEntries!==0||cells.some(cell=>cell.count===null))return false
    // The two views count the same completed entries when every eligible plan has
    // exactly one current location. An area with no eligible plans has no completions.
    return comparison?.status!=='known'||cells.every(cell=>
      cell.count===(comparison.areas.find(area=>area.area===cell.area)?.completedEntries??0))
  }
  return unattributedEntries>0&&cells.every(x=>x.count===null||x.count>0)
})
