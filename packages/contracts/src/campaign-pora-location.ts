import {z} from 'zod'
import {poraLocationId} from './pora-gis'

export const campaignPoraLocationId=z.string().regex(/^fixture-[a-z0-9-]{1,60}$/)
export const campaignPoraLocationPath=(mandate:string,campaign:string)=>
  '/api/v1/campaigns/'+encodeURIComponent(mandate)+'/'+encodeURIComponent(campaign)+'/pora-location'

/** Campaign-level context only: never an assertion about an individual entry. */
export const campaignPoraLocationResponse=z.strictObject({
  synthetic:z.literal(true),
  source:z.literal('pora_event'),
  scope:z.literal('campaign_context'),
  campaignId:campaignPoraLocationId,
  eventId:campaignPoraLocationId,
  catalogId:poraLocationId,
})
