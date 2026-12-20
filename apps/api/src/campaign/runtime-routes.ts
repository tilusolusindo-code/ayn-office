import { Hono } from 'hono'
import type { Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import {
  runtimeCampaignId,runtimeCampaignWorkspace,
} from '../../../../packages/contracts/src/campaign-runtime'
import { delegationId } from '../../../../packages/contracts/src/delegation'
import { accessIdentityAuth,sameOrigin } from '../access/auth'
import type { AccessEnv,AccessVerifier } from '../access/auth'
import type { AccessIdentity } from '../access/identity'
import type { WorkerBindings } from '../env'
import type { postgresCampaignRegister } from './postgres-campaign-register'

const base='/api/v1/workspaces/:workspaceId/mandates/:mandateId/campaigns'
const safeHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
type CampaignRepository=ReturnType<typeof postgresCampaignRegister>
type RepositoryFactory=(env:WorkerBindings,identity:AccessIdentity,idHash:string,mandateId:string)=>CampaignRepository
type Authorized={workspace:string;mandateId:string;identity:AccessIdentity;idHash:string}
type CampaignEnv=AccessEnv & { Variables:{ campaign:Authorized } }
type Failure='unauthorized'|'forbidden'|'invalid_request'|'not_found'|'conflict'|'unavailable'
type FailureStatus=400|401|403|404|409|413|503
const failure=(c:Context<CampaignEnv>,code:Failure,status:FailureStatus)=>
  c.json({error:{code}},status,safeHeaders)

function commandFailure(c:Context<CampaignEnv>,status:'invalid_request'|'not_found'|'conflict') {
  if(status==='invalid_request')return failure(c,status,400)
  if(status==='conflict')return failure(c,status,409)
  return failure(c,status,404)
}

/** Native staging candidate router. Disabled unless the release operator's
 * server-side gate explicitly allows it in development mode. This module is
 * not a Worker mount and does not apply migration 0038.
 */
export function campaignRuntimeRoutes(
  verify:AccessVerifier,repository:RepositoryFactory,enabled:(env:WorkerBindings)=>boolean=()=>false,
) {
  const app=new Hono<CampaignEnv>()
  const {session}=accessIdentityAuth(verify)
  app.onError((_error,c)=>failure(c,'unavailable',503))
  const authorize=createMiddleware<CampaignEnv>(async(c,next)=>{
    c.header('Cache-Control','no-store')
    c.header('X-Content-Type-Options','nosniff')
    if(c.env.APP_MODE!=='development'||!enabled(c.env))return failure(c,'not_found',404)
    const access=await session(c)
    if(!access)return failure(c,'unauthorized',401)
    const workspace=runtimeCampaignWorkspace.safeParse(c.req.param('workspaceId'))
    const mandate=delegationId.safeParse(c.req.param('mandateId'))
    if(!workspace.success||!mandate.success)return failure(c,'not_found',404)
    c.set('campaign',{...access,workspace:workspace.data,mandateId:mandate.data})
    await next()
  })
  const json=createMiddleware<CampaignEnv>(async(c,next)=>{
    if(!sameOrigin(c))return failure(c,'forbidden',403)
    const type=c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()
    if(new URL(c.req.url).searchParams.size||type!=='application/json')return failure(c,'invalid_request',400)
    await next()
  })
  const bounded=bodyLimit({maxSize:2_048,onError:c=>c.json({error:{code:'invalid_request'}},413,safeHeaders)})
  const repo=(c:Context<CampaignEnv>)=>{
    const {identity,idHash,mandateId}=c.get('campaign')
    return repository(c.env,identity,idHash,mandateId)
  }

  app.post(base,authorize,json,bounded,async c=>{
    const {workspace}=c.get('campaign')
    const status=await repo(c).create(workspace,await c.req.json().catch(()=>null))
    if(status!=='recorded'&&status!=='replayed')return commandFailure(c,status)
    return c.json({status},status==='recorded'?201:200,safeHeaders)
  })
  app.get(base+'/:campaignId/register',authorize,async c=>{
    const campaign=runtimeCampaignId.safeParse(c.req.param('campaignId'))
    if(!campaign.success)return failure(c,'not_found',404)
    const params=new URL(c.req.url).searchParams
    const filter=Object.fromEntries(params)
    if(params.size!==Object.keys(filter).length)return failure(c,'invalid_request',400)
    const {workspace}=c.get('campaign')
    const result=await repo(c).page(workspace,campaign.data,filter)
    if(result.status!=='ok')return commandFailure(c,result.status)
    return c.json(result.page,200,safeHeaders)
  })
  app.post(base+'/:campaignId/commands',authorize,json,bounded,async c=>{
    const campaign=runtimeCampaignId.safeParse(c.req.param('campaignId'))
    if(!campaign.success)return failure(c,'not_found',404)
    const input:unknown=await c.req.json().catch(()=>null)
    const {workspace}=c.get('campaign')
    const result=await repo(c).command(workspace,campaign.data,input)
    if(result.status!=='recorded'&&result.status!=='replayed')return commandFailure(c,result.status)
    return c.json(result,result.status==='recorded'&&result.version===1?201:200,safeHeaders)
  })
  return app
}
