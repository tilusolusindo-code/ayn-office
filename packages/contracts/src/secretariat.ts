import { z } from 'zod'
import { delegationId } from './delegation'

export const secretariatPath = (mandate: string) => '/api/v1/secretariat/' + encodeURIComponent(mandate)
export const letterId = z.uuid()
export const letterQuery = z.strictObject({after:letterId.optional()})
const status = z.enum(['registered','assigned','archived'])
const version = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
export const letterCreate = z.strictObject({
  id:letterId,direction:z.enum(['incoming','outgoing']),reference:z.string().trim().min(1).max(100),letterDate:z.iso.date(),
  counterparty:z.string().trim().min(1).max(160),subject:z.string().trim().min(1).max(160),summary:z.string().trim().max(2000),
})
export const letterAssign = z.strictObject({
  version, assigneeId:delegationId, instruction:z.string().trim().min(1).max(1000),
})
export const letterArchive = z.strictObject({version})
export const lettersPage = z.object({
  entries:z.array(letterCreate.extend({status,version,instruction:z.string(),assigneeEmail:z.email().nullable(),
    canAssign:z.boolean(),canArchive:z.boolean()})).max(20),
  next:letterId.nullable(),
})
export const letterAssignees = z.object({
  entries:z.array(z.object({id:delegationId,email:z.email()})).max(20),next:delegationId.nullable(),
})
export const letterAssigneesQuery = z.strictObject({after:delegationId.optional()})
export type LetterCreate = z.infer<typeof letterCreate>
export type LetterAssign = z.infer<typeof letterAssign>
export type LettersPage = z.infer<typeof lettersPage>

export const documentKind = z.enum(['document','template'])
export const documentCategory = z.enum(['general','assignment_letter','committee_decree','proposal','minutes','receipt','budget','event_report','certificate'])
export const documentConfidentiality = z.enum(['office','confidential'])
const documentText = {
  title:z.string().trim().min(1).max(160),
  content:z.string().trim().min(1).max(5000),
}
const templateSource = z.strictObject({ id:letterId, version })
const documentIdentity = { id:letterId, category:documentCategory, confidentiality:documentConfidentiality }
const directDocument = z.strictObject({ ...documentIdentity,...documentText,kind:documentKind })
const fromTemplate = z.strictObject({ ...documentIdentity,kind:z.literal('document'),source:templateSource })
export const documentCreate = z.union([directDocument,fromTemplate])
export const documentUpdate = z.strictObject({ ...documentText,version })
export const documentFinalize = z.strictObject({ version })
export const documentListQuery = z.strictObject({ kind:documentKind,after:letterId.optional() })
const queryVersion = z.string().regex(/^[1-9][0-9]{0,15}$/).transform(Number).pipe(version)
export const documentDetailQuery = z.strictObject({ version:queryVersion.optional() })
export const documentHistoryQuery = z.strictObject({ before:queryVersion.optional() })
const documentSummary = z.object({ ...documentIdentity,kind:documentKind,title:documentText.title,version,status:z.enum(['draft','final']) })
export const documentList = z.object({ entries:z.array(documentSummary).max(20),next:letterId.nullable(),canRestrict:z.boolean() })
export const documentDetail = documentSummary.extend({
  content:documentText.content,source:templateSource.nullable(),canEdit:z.boolean(),canFinalize:z.boolean(),createdAt:z.iso.datetime(),
})
export const documentHistory = z.object({
  entries:z.array(z.object({ version,title:documentText.title,status:z.enum(['draft','final']),createdAt:z.iso.datetime() })).max(20),
  next:version.nullable(),
})
export type DocumentCreate = z.infer<typeof documentCreate>
export type DocumentUpdate = z.infer<typeof documentUpdate>
export type DocumentList = z.infer<typeof documentList>
export type DocumentDetail = z.infer<typeof documentDetail>
