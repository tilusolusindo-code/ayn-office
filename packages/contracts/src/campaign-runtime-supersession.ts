import { z } from 'zod'

const reason=z.enum(['schedule_changed','scope_changed','correction'])
const instant=z.iso.datetime({precision:3}).refine(value=>
  Number.isFinite(Date.parse(value))&&new Date(Date.parse(value)).toISOString()===value)
export const runtimeCampaignSupersede=z.strictObject({
  successorId:z.uuid(),requestId:z.uuid(),expectedVersion:z.literal(1),reasonCode:reason,
  kind:z.enum(['activity','visit']),title:z.string().trim().min(1).max(160),
  startsAt:instant,endsAt:instant,
}).refine(value=>value.startsAt<value.endsAt)
export const runtimeCampaignSupersessionDecision=z.enum(['recorded','replayed','invalid_request','not_found','conflict'])
export const runtimeCampaignSuccessor=z.strictObject({
  originalEntryId:z.uuid(),
  successor:z.strictObject({id:z.uuid(),reasonCode:reason,supersededAt:instant}).nullable(),
})
