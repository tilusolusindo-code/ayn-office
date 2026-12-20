import { Hono } from 'hono'
import { runtimeCampaignId,runtimeCampaignWorkspace } from '../../../../packages/contracts/src/campaign-runtime'
import { delegationId } from '../../../../packages/contracts/src/delegation'
import { accessIdentityAuth,sessionId } from '../access/auth'
import type { AccessEnv,AccessVerifier } from '../access/auth'
import type { QueryClient,TransactionClient } from '../access/postgres-delegation'
import type { WorkerBindings } from '../env'
import { scopePostgres } from '../postgres/request-scope'
import { readRuntimeCampaignPoraContext } from './postgres-campaign-pora-context'

type Db=QueryClient & TransactionClient
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}

/** Default-off authenticated candidate; only the development staging profile mounts this read route. */
export function campaignRuntimePoraContextRoutes(
  verify:AccessVerifier,database:(env:WorkerBindings)=>Db,enabled:(env:WorkerBindings)=>boolean=()=>false,
) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  app.notFound(c=>c.json({error:{code:'not_found'}},404,headers))
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,headers))
  app.get('/api/v1/workspaces/:workspaceId/mandates/:mandateId/campaigns/:campaignId/pora-context',async c=>{
    if(c.env.APP_MODE!=='development'||!enabled(c.env))return c.json({error:{code:'not_found'}},404,headers)
    const token=sessionId(c)
    const access=token&&await session(c)
    if(!token||!access)return c.json({error:{code:'unauthorized'}},401,headers)
    const workspace=runtimeCampaignWorkspace.safeParse(c.req.param('workspaceId'))
    const mandate=delegationId.safeParse(c.req.param('mandateId'))
    const campaign=runtimeCampaignId.safeParse(c.req.param('campaignId'))
    if(!workspace.success||!mandate.success||!campaign.success)return c.json({error:{code:'not_found'}},404,headers)
    if(new URL(c.req.url).searchParams.size)return c.json({error:{code:'invalid_request'}},400,headers)
    const db=scopePostgres(database(c.env),access.identity.subject,token,mandate.data)
    const result=await readRuntimeCampaignPoraContext(db,{
      ...access,workspace:workspace.data,campaignId:campaign.data,mandateId:mandate.data,
    })
    if(!result)return c.json({error:{code:'not_found'}},404,headers)
    return c.json(result,200,headers)
  })
  return app
}
