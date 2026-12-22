import {z} from 'zod'
import {annualAgendaArtifactPath} from './annual-agenda-runtime'

export const annualAgendaDownloadFormat=z.enum(['pdf','xlsx'])
export type AnnualAgendaDownloadFormat=z.infer<typeof annualAgendaDownloadFormat>
/** Same-origin, empty-body POST. The mandate is rechecked before download auditing. */
export const annualAgendaDownloadPath=(workspaceId:string,artifactId:string,format:AnnualAgendaDownloadFormat,mandateId:string)=>
  annualAgendaArtifactPath(workspaceId,artifactId)+'/download/'+format+'?'+new URLSearchParams({mandateId})

/** Native final Agenda only. Absent archival evidence is explicit and is not a zero. */
export const annualAgendaManifestResponse=z.strictObject({
  artifactId:z.string().regex(/^[a-z0-9_-]{1,64}$/),year:z.int().min(2000).max(2098),
  timezone:z.literal('Asia/Jakarta'),fromInclusive:z.iso.date(),toExclusive:z.iso.date(),
  source:z.literal('native_office_agenda_at_capture'),definitionVersion:z.literal('agenda-scheduled-wib-start-v1'),
  capturedAt:z.iso.datetime(),reviewRequestedAt:z.iso.datetime(),approvedAt:z.iso.datetime(),finalizedAt:z.iso.datetime(),
  approvedByRole:z.literal('owner'),separationOfDuties:z.literal(true),
  monthly:z.array(z.int().nonnegative()).length(12),quarterly:z.array(z.int().nonnegative()).length(4),annual:z.int().nonnegative(),
  sourceRecordVersions:z.literal('not_recorded'),geographicBoundary:z.literal('not_applicable'),
  kpi:z.literal('not_applicable'),attachments:z.literal('not_included'),
  lateDataPolicy:z.literal('final_not_recomputed'),downloadAudit:z.literal('preparation_required_not_receipt'),
}).refine(m=>Date.parse(m.capturedAt)<=Date.parse(m.reviewRequestedAt)
  &&Date.parse(m.reviewRequestedAt)<=Date.parse(m.approvedAt)&&Date.parse(m.approvedAt)<=Date.parse(m.finalizedAt)
  &&m.fromInclusive===m.year+'-01-01'&&m.toExclusive===(m.year+1)+'-01-01'
  &&m.quarterly.every((amount,i)=>amount===m.monthly.slice(i*3,i*3+3).reduce((a,b)=>a+b,0))
  &&m.annual===m.quarterly.reduce((a,b)=>a+b,0))
export type AnnualAgendaManifest=z.infer<typeof annualAgendaManifestResponse>
export const annualAgendaManifestPath=(workspaceId:string,artifactId:string,mandateId:string)=>
  annualAgendaArtifactPath(workspaceId,artifactId)+'/manifest?'+new URLSearchParams({mandateId})
