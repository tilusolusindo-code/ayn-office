import { z } from 'zod'
import { delegationId } from './delegation'
import { poraLocationId } from './pora-gis'
import { runtimeCampaignId } from './campaign-runtime'

export const runtimeCampaignPoraContextPath=(workspace:string,mandate:string,campaign:string)=>
  '/api/v1/workspaces/'+encodeURIComponent(workspace)+'/mandates/'+encodeURIComponent(mandate)+
    '/campaigns/'+encodeURIComponent(campaign)+'/pora-context'

/** Mutable catalog label of an owned event, not register-entry geography. */
export const runtimeCampaignPoraContext=z.strictObject({
  campaignId:runtimeCampaignId,
  eventId:delegationId,
  catalogId:poraLocationId,
  locationCatalog:z.literal('synthetic'),
  source:z.literal('pora_event'),
  scope:z.literal('current_campaign_event_context'),
})
