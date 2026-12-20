import {z} from 'zod'
import {annualExecutiveReportQuery,annualExecutiveReportResponse} from './annual-executive-report'

export const annualArtifactId=z.string().regex(/^fixture-[a-z0-9-]{1,60}$/)
export const annualArtifactDraft=annualExecutiveReportQuery
export const annualArtifactReview=z.strictObject({decision:z.enum(['approve','return'])})

const stamp=z.iso.datetime({precision:3})
export const annualArtifactResponse=z.strictObject({
  artifactId:annualArtifactId,synthetic:z.literal(true),
  state:z.enum(['draft','review_requested','approved','returned','final']),
  createdAt:stamp,requestedAt:stamp.nullable(),reviewedAt:stamp.nullable(),finalizedAt:stamp.nullable(),
  report:annualExecutiveReportResponse,
})
export type AnnualArtifactResponse=z.infer<typeof annualArtifactResponse>

export function annualArtifactPath(
  workspace:string,artifactId:string,action?:'draft'|'request-review'|'review'|'finalize',
){
  const base=`/api/v1/workspaces/${encodeURIComponent(workspace)}/analytics/annual-executive-artifacts/${encodeURIComponent(artifactId)}`
  return action?base+'/'+action:base
}
