import {Hono} from 'hono'
import {campaignPoraLocationId,campaignPoraLocationResponse} from '../../../../packages/contracts/src/campaign-pora-location'
import {accessIdentityAuth,sessionId} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import {readFixtureCampaignPoraLocation} from './fixture-campaign-pora-location'

/** Explicitly mounted by local fixtures only; never by a Worker entrypoint. */
export function campaignPoraLocationFixtureRoutes(verify:AccessVerifier,db:QueryClient & TransactionClient) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  const headers={'Cache-Control':'no-store'}
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,headers))
  app.notFound(c=>c.json({error:{code:'not_found'}},404,headers))
  app.get('/api/v1/campaigns/:mandateId/:campaignId/pora-location',async c=>{
    if(c.env.APP_MODE!=='development')return c.notFound()
    const token=sessionId(c)
    const access=token&&await session(c)
    if(!token||!access)return c.json({error:{code:'unauthorized'}},401,headers)
    const mandate=campaignPoraLocationId.safeParse(c.req.param('mandateId'))
    const campaign=campaignPoraLocationId.safeParse(c.req.param('campaignId'))
    if(!mandate.success||!campaign.success)return c.notFound()
    if(new URL(c.req.url).searchParams.size)return c.json({error:{code:'invalid_request'}},400,headers)
    const result=await readFixtureCampaignPoraLocation(db,{...access,sessionToken:token,mandateId:mandate.data,
      campaignId:campaign.data})
    if(result.status!=='ok')return c.notFound()
    const {synthetic,source,scope,eventId,catalogId}=result
    return c.json(campaignPoraLocationResponse.parse({synthetic,source,scope,campaignId:campaign.data,eventId,catalogId}),
      200,headers)
  })
  return app
}
