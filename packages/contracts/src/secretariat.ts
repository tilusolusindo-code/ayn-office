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
