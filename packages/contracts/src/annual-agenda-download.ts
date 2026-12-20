import {z} from 'zod'
import {annualAgendaArtifactPath} from './annual-agenda-runtime'

export const annualAgendaDownloadFormat=z.enum(['pdf','xlsx'])
export type AnnualAgendaDownloadFormat=z.infer<typeof annualAgendaDownloadFormat>
/** Same-origin, empty-body POST. The mandate is rechecked before download auditing. */
export const annualAgendaDownloadPath=(workspaceId:string,artifactId:string,format:AnnualAgendaDownloadFormat,mandateId:string)=>
  annualAgendaArtifactPath(workspaceId,artifactId)+'/download/'+format+'?'+new URLSearchParams({mandateId})
