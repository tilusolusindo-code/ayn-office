import { z } from 'zod'
import { delegationId } from './delegation'
import { poraLocationId } from './pora-gis'
import { runtimeCampaignId } from './campaign-runtime'

// PORA versions are PostgreSQL BIGINT and must not round in JavaScript.
const sourceVersion=z.string().regex(/^[1-9][0-9]{0,18}$/)
  .refine(value=>value.length<19||value<='9223372036854775807')
export const runtimeCampaignCatalogBindingInput=z.strictObject({
  requestId:z.uuid(),sourceEventId:delegationId,sourceVersion,catalogId:poraLocationId,confirmed:z.literal(true),
})
export const runtimeCampaignCatalogBindingDecision=z.enum(['recorded','replayed','invalid_request','not_found','conflict'])
const fields={eventId:delegationId,sourceVersion,catalogId:poraLocationId}
export const runtimeCampaignCatalogBinding=z.strictObject({
  campaignId:runtimeCampaignId,
  entryId:z.uuid(),
  source:z.literal('campaign_owned_pora_event'),
  locationCatalog:z.literal('synthetic'),
  interpretation:z.literal('confirmed_catalog_binding_not_visit_evidence'),
  current:z.strictObject({...fields,canBind:z.boolean()}),
  recorded:z.strictObject({...fields,planVersion:z.literal(1),confirmedAt:z.iso.datetime({precision:3})}).nullable(),
}).refine(value=>!value.recorded||(!value.current.canBind&&value.recorded.eventId===value.current.eventId))
