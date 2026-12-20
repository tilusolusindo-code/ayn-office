import {z} from 'zod'

export const annualAgendaArtifactId=z.string().regex(/^[a-z0-9_-]{1,64}$/)
export const annualAgendaYear=z.int().min(2000).max(2098)
export const annualAgendaArtifactScope=z.strictObject({mandateId:z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)})
export const annualAgendaArtifactCommand=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('capture'),year:annualAgendaYear}),
  z.strictObject({action:z.literal('request_review')}),
  z.strictObject({action:z.literal('review'),decision:z.enum(['approve','return'])}),
  z.strictObject({action:z.literal('finalize')}),
])
const annualAgendaArtifactShape={
  id:annualAgendaArtifactId,year:annualAgendaYear,source:z.literal('native_office_agenda_at_capture'),
  timezone:z.literal('Asia/Jakarta'),capturedAt:z.iso.datetime(),closedAtCapture:z.boolean(),
  monthly:z.array(z.int().min(0)).length(12),
  state:z.enum(['draft','review_requested','returned','approved','final']),finalizedAt:z.iso.datetime().nullable(),
}
const archiveMatches=(value:{state:string;finalizedAt:string|null;closedAtCapture:boolean})=>
  (value.state==='final')===(value.finalizedAt!==null)&&(!value.finalizedAt||value.closedAtCapture)
export const annualAgendaArtifactResponse=z.strictObject(annualAgendaArtifactShape).refine(archiveMatches)
export const annualAgendaRuntimeListResponse=z.strictObject({
  entries:z.array(z.strictObject({...annualAgendaArtifactShape,
    allowedActions:z.array(z.enum(['request_review','review','finalize'])).max(1),
  }).refine(archiveMatches)).max(20),
  hasMore:z.boolean(),role:z.enum(['owner','assistant']),
})
export const annualAgendaRuntimeListPath=(workspaceId:string)=>
  '/api/v1/workspaces/'+encodeURIComponent(workspaceId)+'/analytics/annual-agenda'
export const annualAgendaArtifactPath=(workspaceId:string,artifactId:string)=>
  '/api/v1/workspaces/'+encodeURIComponent(workspaceId)+'/analytics/annual-agenda/'+encodeURIComponent(artifactId)
