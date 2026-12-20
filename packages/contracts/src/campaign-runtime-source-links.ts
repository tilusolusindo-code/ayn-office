import { z } from 'zod'

const sourceKind=z.enum(['agenda','task'])
export const runtimeCampaignSourceAttach=z.strictObject({
  requestId:z.uuid(),kind:sourceKind,sourceId:z.uuid(),
})
export const runtimeCampaignSourceDecision=z.enum(['recorded','replayed','invalid_request','not_found','conflict'])
export const runtimeCampaignSourceLinks=z.strictObject({
  campaignId:z.uuid(),entryId:z.uuid(),
  links:z.array(z.strictObject({
    id:z.uuid(),kind:sourceKind,provenance:z.literal('explicit_operational_association'),
    linkedAt:z.iso.datetime({precision:3}),
  })).max(2).refine(items=>new Set(items.map(x=>x.kind)).size===items.length),
})
