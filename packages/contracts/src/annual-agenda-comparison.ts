import {z} from 'zod'
import {annualAgendaArtifactId,annualAgendaArtifactScope,annualAgendaYear} from './annual-agenda-runtime'

export const annualAgendaComparisonQuery=annualAgendaArtifactScope.extend({
  fromArtifactId:annualAgendaArtifactId,toArtifactId:annualAgendaArtifactId,
}).refine(q=>q.fromArtifactId!==q.toArtifactId)
const artifact=z.strictObject({
  id:annualAgendaArtifactId,year:annualAgendaYear,capturedAt:z.iso.datetime(),finalizedAt:z.iso.datetime(),
  monthly:z.array(z.int().min(0)).length(12),total:z.int().min(0),
}).refine(a=>a.monthly.reduce((sum,count)=>sum+count,0)===a.total)
export const annualAgendaComparisonResponse=z.strictObject({
  metric:z.literal('native_office_agenda_at_capture'),timezone:z.literal('Asia/Jakarta'),
  from:artifact,to:artifact,monthlyDelta:z.array(z.int()).length(12),totalDelta:z.int(),
  interpretation:z.literal('difference_in_archived_agenda_counts_not_performance_or_causal_impact'),
}).refine(c=>c.from.year!==c.to.year&&c.from.id!==c.to.id&&c.to.total-c.from.total===c.totalDelta&&
  c.monthlyDelta.every((n,i)=>n===c.to.monthly[i]!-c.from.monthly[i]!))
export const annualAgendaComparisonPath=(workspaceId:string)=>
  '/api/v1/workspaces/'+encodeURIComponent(workspaceId)+'/analytics/annual-agenda-comparison'
