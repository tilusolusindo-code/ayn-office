import { z } from 'zod'
import { teamAttachmentMaxBytes, teamAttachmentName, teamAttachmentTypes } from './team'

export const archiveAttachmentLimit = 8
export const archiveAttachmentMaxBytes = teamAttachmentMaxBytes
export const archiveAttachmentId = z.uuid()
const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
export const archiveAttachmentQuery = z.strictObject({
  version:z.string().regex(/^[1-9][0-9]{0,15}$/).transform(Number).pipe(version),
})
export const archiveAttachment = z.strictObject({id:archiveAttachmentId,name:teamAttachmentName,contentType:teamAttachmentTypes})
export const archiveAttachmentPage = z.object({
  entries:z.array(archiveAttachment.extend({size:z.number().int().positive().max(archiveAttachmentMaxBytes),version})).max(archiveAttachmentLimit),
  canUpload:z.boolean(),
  canDownload:z.boolean(),
})
export type ArchiveAttachment = z.infer<typeof archiveAttachment>
export type ArchiveAttachmentPage = z.infer<typeof archiveAttachmentPage>
