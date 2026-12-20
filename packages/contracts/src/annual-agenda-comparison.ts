import {z} from 'zod'
import {annualAgendaArtifactId,annualAgendaArtifactScope,annualAgendaYear} from './annual-agenda-runtime'

export const annualAgendaComparisonQuery=annualAgendaArtifactScope.extend({
  fromArtifactId:annualAgendaArtifactId,toArtifactId:annualAgendaArtifactId,includeBasis:z.literal('yes').optional(),
}).refine(q=>q.fromArtifactId!==q.toArtifactId)
const artifact=z.strictObject({
  id:annualAgendaArtifactId,year:annualAgendaYear,capturedAt:z.iso.datetime(),finalizedAt:z.iso.datetime(),
  monthly:z.array(z.int().min(0)).length(12),total:z.int().min(0),
}).refine(a=>a.monthly.reduce((sum,count)=>sum+count,0)===a.total)
const window=z.strictObject({fromInclusive:z.iso.date(),toExclusive:z.iso.date()})
export const annualAgendaComparisonBasis=z.strictObject({
  definitionVersion:z.literal('agenda-scheduled-wib-start-v1'),
  population:z.literal('same_workspace_scheduled_office_agenda_at_capture'),
  cadence:z.literal('year'),
  calendar:z.literal('Asia/Jakarta'),
  fromPeriod:window,toPeriod:window,
  sourceRecordVersions:z.literal('not_recorded'),
  geographicBoundary:z.literal('not_applicable'),
  lateDataPolicy:z.literal('final_not_recomputed'),
})
export const annualAgendaYearWindow=(year:number)=>({fromInclusive:year+'-01-01',toExclusive:(year+1)+'-01-01'})
const fitsYear=(period:z.infer<typeof window>,year:number)=>{
  const expected=annualAgendaYearWindow(year)
  return period.fromInclusive===expected.fromInclusive&&period.toExclusive===expected.toExclusive
}
export const annualAgendaComparisonResponse=z.strictObject({
  metric:z.literal('native_office_agenda_at_capture'),timezone:z.literal('Asia/Jakarta'),
  from:artifact,to:artifact,monthlyDelta:z.array(z.int()).length(12),totalDelta:z.int(),
  basis:annualAgendaComparisonBasis.optional(),
  interpretation:z.literal('difference_in_archived_agenda_counts_not_performance_or_causal_impact'),
}).refine(c=>c.from.year!==c.to.year&&c.from.id!==c.to.id&&c.to.total-c.from.total===c.totalDelta&&
  (!c.basis||(fitsYear(c.basis.fromPeriod,c.from.year)&&fitsYear(c.basis.toPeriod,c.to.year)))&&
  c.monthlyDelta.every((n,i)=>n===c.to.monthly[i]!-c.from.monthly[i]!))
export const annualAgendaComparisonPath=(workspaceId:string)=>
  '/api/v1/workspaces/'+encodeURIComponent(workspaceId)+'/analytics/annual-agenda-comparison'
