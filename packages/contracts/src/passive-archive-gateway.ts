import {z} from 'zod'
const reason=z.enum(['invalid_name','invalid_mime','invalid_size','invalid_utf8','unsafe_text','storage','integrity'])
export const passiveArchiveQuery=z.strictObject({version:z.string().regex(/^[1-9][0-9]{0,15}$/).transform(Number).pipe(z.int().positive())})
export const passiveArchivePage=z.strictObject({
  canUpload:z.boolean(),
  entries:z.array(z.strictObject({
    id:z.uuid(),name:z.string().min(1).max(120),size:z.int().min(1).max(65536),
    status:z.enum(['quarantined','sealed','blocked','failed']),reason:reason.nullable(),
    policy:z.literal('ayn-passive-text-v1'),createdAt:z.iso.datetime({precision:3}),checkedAt:z.iso.datetime({precision:3}).nullable(),
    legalHold:z.boolean().optional(), // visible to office owners only
  })).max(32),
})
export const passiveArchiveUploadResponse=z.strictObject({status:z.enum(['sealed','replayed','blocked']),reason:reason.nullable()})
export const passiveArchiveHoldRequest=z.strictObject({hold:z.boolean()})
export const passiveArchiveHoldResponse=z.strictObject({legalHold:z.boolean()})
export const passiveArchiveResealResponse=z.strictObject({status:z.enum(['resealed','not_needed'])})
export type PassiveArchiveReason=z.infer<typeof reason>
