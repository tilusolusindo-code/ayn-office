import { Hono } from 'hono'
import { campaignFixtureEntryId } from '../../../../packages/contracts/src/campaign-entry-links'
import { delegationId } from '../../../../packages/contracts/src/delegation'
import { accessIdentityAuth, sessionId } from '../access/auth'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import type { TransactionClient } from '../access/postgres-delegation'
import { readCampaignFixtureEntryLinks } from './fixture-entry-links'

/** Explicitly opt in only in a disposable bridge; do not mount on a Worker. */
export function campaignEntryLinksFixtureRoutes(verify: AccessVerifier, db: TransactionClient) {
  const router=new Hono<AccessEnv>()
  const { session }=accessIdentityAuth(verify)
  router.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,{'Cache-Control':'no-store'}))
  router.get('/api/v1/campaigns/:mandateId/:campaignId/register/:entryId/links',async c=>{
    c.header('Cache-Control','no-store')
    if(c.env.APP_MODE!=='development')return c.json({error:{code:'not_found'}},404)
    const access=await session(c),sessionToken=sessionId(c)
    if(!access||!sessionToken)return c.json({error:{code:'unauthorized'}},401)
    const mandate=delegationId.safeParse(c.req.param('mandateId'))
    const campaign=campaignFixtureEntryId.safeParse(c.req.param('campaignId'))
    const entry=campaignFixtureEntryId.safeParse(c.req.param('entryId'))
    if(!mandate.success||!campaign.success||!entry.success)return c.json({error:{code:'not_found'}},404)
    if(new URL(c.req.url).searchParams.size)return c.json({error:{code:'invalid_request'}},400)
    const result=await readCampaignFixtureEntryLinks(db,{...access,sessionToken,mandateId:mandate.data,campaignId:campaign.data},entry.data)
    return result?c.json(result):c.json({error:{code:'not_found'}},404)
  })
  return router
}
