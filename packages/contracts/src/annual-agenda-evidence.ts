import {z} from 'zod'
import {annualAgendaArtifactId,annualAgendaArtifactPath,annualAgendaYear} from './annual-agenda-runtime'

// The Agenda seal and current PORA coverage are separate authorities, never a joint publication.
export const annualAgendaEvidencePath=(workspaceId:string,artifactId:string)=>
  annualAgendaArtifactPath(workspaceId,artifactId)+'/evidence'
const evidenceCount=z.int().nonnegative()
export const annualAgendaEvidenceResponse=z.strictObject({
  year:annualAgendaYear,timezone:z.literal('Asia/Jakarta'),observedAt:z.iso.datetime(),
  state:z.literal('independent_evidence_not_joint_publication'),
  agenda:z.strictObject({id:annualAgendaArtifactId,total:evidenceCount,capturedAt:z.iso.datetime(),
    finalizedAt:z.iso.datetime(),definition:z.literal('sealed_scheduled_office_starts_wib')}),
  pora:z.strictObject({completed:evidenceCount,verifiedFinal:evidenceCount,notVerified:evidenceCount,
    finalizedAfterAgendaCapture:evidenceCount,definition:z.literal('current_completed_starts_wib_and_verified_lpj_at_observation')}),
}).refine(r=>r.pora.completed===r.pora.verifiedFinal+r.pora.notVerified
  &&r.pora.finalizedAfterAgendaCapture<=r.pora.verifiedFinal
  &&r.agenda.capturedAt>=new Date(Date.UTC(r.year+1,0,1)-7*3600000).toISOString()
  &&r.agenda.capturedAt<=r.agenda.finalizedAt&&r.agenda.finalizedAt<=r.observedAt)
