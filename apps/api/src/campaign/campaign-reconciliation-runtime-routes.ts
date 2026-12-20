import {Hono} from 'hono'
import {runtimeCampaignId,runtimeCampaignWorkspace} from '../../../../packages/contracts/src/campaign-runtime'
import {delegationId} from '../../../../packages/contracts/src/delegation'
import {accessIdentityAuth,sessionId} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'
import {scopePostgres} from '../postgres/request-scope'
import {postgresCampaignReconciliation} from './postgres-campaign-reconciliation'

type Db=QueryClient & TransactionClient
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}

/** Native comparator candidate. Server release opt-in only, no Worker mount. */
export function campaignRuntimeReconciliationRoutes(
  verify:AccessVerifier,database:(env:WorkerBindings)=>Db,enabled:(env:WorkerBindings)=>boolean=()=>false,
) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  app.notFound(c=>c.json({error:{code:'not_found'}},404,headers))
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,headers))
  app.get('/api/v1/workspaces/:workspaceId/mandates/:mandateId/campaigns/:campaignId/reconciliation',async c=>{
    if(c.env.APP_MODE!=='development'||!enabled(c.env))return c.json({error:{code:'not_found'}},404,headers)
    const token=sessionId(c)
    const actor=token&&await session(c)
    if(!actor||!token)return c.json({error:{code:'unauthorized'}},401,headers)
    const workspace=runtimeCampaignWorkspace.safeParse(c.req.param('workspaceId'))
    const mandate=delegationId.safeParse(c.req.param('mandateId'))
    const campaign=runtimeCampaignId.safeParse(c.req.param('campaignId'))
    if(!workspace.success||!mandate.success||!campaign.success)return c.json({error:{code:'not_found'}},404,headers)
    const params=new URL(c.req.url).searchParams
    const q=Object.fromEntries(params)
    if(params.size!==Object.keys(q).length)return c.json({error:{code:'invalid_request'}},400,headers)
    const db=scopePostgres(database(c.env),actor.identity.subject,token,mandate.data)
    const result=await postgresCampaignReconciliation(db,{workspace:workspace.data,campaignId:campaign.data,
      mandateId:mandate.data,email:actor.identity.email},q)
    if(result.status==='not_found')return c.json({error:{code:'not_found'}},404,headers)
    if(result.status==='invalid_request')return c.json({error:{code:'invalid_request'}},400,headers)
    return c.json(result.data,200,headers)
  })
  return app
}
