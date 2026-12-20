import { Hono } from 'hono'
import type { Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { runtimeCampaignId,runtimeCampaignWorkspace } from '../../../../packages/contracts/src/campaign-runtime'
import { delegationId } from '../../../../packages/contracts/src/delegation'
import { accessIdentityAuth,sameOrigin,sessionId } from '../access/auth'
import type { AccessEnv,AccessVerifier } from '../access/auth'
import type { AccessIdentity } from '../access/identity'
import type { QueryClient,TransactionClient } from '../access/postgres-delegation'
import type { WorkerBindings } from '../env'
import { scopePostgres } from '../postgres/request-scope'
import { postgresCampaignCatalogBinding } from './postgres-campaign-catalog-binding'

type Db=QueryClient & TransactionClient
type Scope={workspace:string;mandate:string;campaign:string;entry:string;identity:AccessIdentity;token:string}
type BindingEnv=AccessEnv & {Variables:{catalogBindingScope:Scope}}
const path='/api/v1/workspaces/:workspaceId/mandates/:mandateId/campaigns/:campaignId/register/:entryId/location-binding'
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
const missing=(c:Context<BindingEnv>)=>c.json({error:{code:'not_found'}},404,headers)
const invalid=(c:Context<BindingEnv>)=>c.json({error:{code:'invalid_request'}},400,headers)

/** Default-off. Mount only after a verified release check for migration 0047. */
export function campaignCatalogBindingRoutes(
  verify:AccessVerifier,database:(env:WorkerBindings)=>Db,enabled:(env:WorkerBindings)=>boolean=()=>false,
) {
  const app=new Hono<BindingEnv>()
  const {session}=accessIdentityAuth(verify)
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,headers))
  const authorize=createMiddleware<BindingEnv>(async(c,next)=>{
    c.header('Cache-Control','no-store')
    c.header('X-Content-Type-Options','nosniff')
    if(c.env.APP_MODE!=='development'||!enabled(c.env))return missing(c)
    const token=sessionId(c)
    const access=token&&await session(c)
    if(!token||!access)return c.json({error:{code:'unauthorized'}},401,headers)
    const workspace=runtimeCampaignWorkspace.safeParse(c.req.param('workspaceId'))
    const mandate=delegationId.safeParse(c.req.param('mandateId'))
    const campaign=runtimeCampaignId.safeParse(c.req.param('campaignId'))
    const entry=runtimeCampaignId.safeParse(c.req.param('entryId'))
    if(!workspace.success||!mandate.success||!campaign.success||!entry.success)return missing(c)
    if(new URL(c.req.url).searchParams.size)return invalid(c)
    c.set('catalogBindingScope',{workspace:workspace.data,mandate:mandate.data,campaign:campaign.data,entry:entry.data,
      identity:access.identity,token})
    await next()
  })
  const json=createMiddleware<BindingEnv>(async(c,next)=>{
    if(!sameOrigin(c))return c.json({error:{code:'forbidden'}},403,headers)
    const type=c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()
    if(type!=='application/json')return invalid(c)
    await next()
  })
  const bounded=bodyLimit({maxSize:2_048,onError:c=>c.json({error:{code:'invalid_request'}},413,headers)})
  const lookup=(c:Context<BindingEnv>)=>{
    const {workspace,mandate,campaign,entry,identity,token}=c.get('catalogBindingScope')
    const repo=postgresCampaignCatalogBinding(scopePostgres(database(c.env),identity.subject,token,mandate))
    return {workspace,campaign,entry,repo}
  }
  app.get(path,authorize,async c=>{
    const {workspace,campaign,entry,repo}=lookup(c)
    const response=await repo.preview(workspace,campaign,entry)
    if(response.status==='not_found')return missing(c)
    if(response.status==='invalid_request')return invalid(c)
    return c.json(response.data,200,headers)
  })
  app.post(path,authorize,json,bounded,async c=>{
    const {workspace,campaign,entry,repo}=lookup(c)
    const status=await repo.confirm(workspace,campaign,entry,await c.req.json().catch(()=>null))
    if(status==='not_found')return missing(c)
    if(status==='invalid_request')return invalid(c)
    if(status==='conflict')return c.json({error:{code:'conflict'}},409,headers)
    return c.json({status},status==='recorded'?201:200,headers)
  })
  return app
}
