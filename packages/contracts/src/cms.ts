import { z } from 'zod'
import { articleSlug } from './public-snapshot'

export const cmsPath = (mandate: string) => '/api/v1/cms/' + encodeURIComponent(mandate) + '/drafts'
export const cmsId = z.uuid()
const version = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER-1)
const copy = {title:z.string().trim().min(1).max(120),content:z.string().trim().min(1).max(4000)}
export const cmsCreate = z.strictObject({id:cmsId,slug:articleSlug,...copy})
export const cmsEdit = z.strictObject({version,...copy})
export const cmsSubmit = z.strictObject({version})
export const cmsDecision = z.discriminatedUnion('decision',[
  z.strictObject({version,decision:z.literal('approve')}),
  z.strictObject({version,decision:z.literal('request_changes'),reason:z.string().trim().min(1).max(500)}),
])
export const cmsQuery = z.strictObject({after:cmsId.optional()})
const cmsEntry = cmsCreate.extend({version,status:z.enum(['draft','in_review','changes_requested','approved']),
  reason:z.string().nullable(),canEdit:z.boolean(),canSubmit:z.boolean(),canDecide:z.boolean()})
export const cmsPage = z.object({entries:z.array(cmsEntry).max(20),next:cmsId.nullable(),canCreate:z.boolean(),canExport:z.boolean(),demoEnabled:z.boolean()})
export type CmsPage = z.infer<typeof cmsPage>
export type CmsCreate = z.infer<typeof cmsCreate>
export type CmsEdit = z.infer<typeof cmsEdit>
export type CmsDecision = z.infer<typeof cmsDecision>
