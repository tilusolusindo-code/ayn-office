import { Hono } from 'hono'
import type { Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { runtimeCampaignId,runtimeCampaignWorkspace } from '../../../../packages/contracts/src/campaign-runtime'
import { delegationId } from '../../../../packages/contracts/src/delegation'
import { accessIdentityAuth,sameOrigin } from '../access/auth'
import type { AccessEnv,AccessVerifier } from '../access/auth'
import type { AccessIdentity } from '../access/identity'
import type { WorkerBindings } from '../env'
import type { postgresCampaignSupersession } from './postgres-campaign-supersession'

const path='/api/v1/workspaces/:workspaceId/mandates/:mandateId/campaigns/:campaignId/register/:entryId'
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
type Scope={workspace:string;mandateId:string;campaignId:string;entryId:string;identity:AccessIdentity;idHash:string}
type SupersessionEnv=AccessEnv & {Variables:{supersessionScope:Scope}}
type RepositoryFactory=(env:WorkerBindings,identity:AccessIdentity,idHash:string,mandateId:string)=>
  ReturnType<typeof postgresCampaignSupersession>
type Code='invalid_request'|'not_found'|'conflict'|'forbidden'|'unauthorized'|'unavailable'
const failure=(c:Context<SupersessionEnv>,code:Code,status:400|401|403|404|409|503)=>
  c.json({error:{code}},status,headers)

/** Disabled unless a verified staging release flag is explicitly supplied. */
export function campaignRuntimeSupersessionRoutes(
  verify:AccessVerifier,repository:RepositoryFactory,enabled:(env:WorkerBindings)=>boolean=()=>false,
) {
  const app=new Hono<SupersessionEnv>()
  const {session}=accessIdentityAuth(verify)
  app.onError((_error,c)=>failure(c,'unavailable',503))
  const authorize=createMiddleware<SupersessionEnv>(async(c,next)=>{
    c.header('Cache-Control','no-store')
    c.header('X-Content-Type-Options','nosniff')
    if(c.env.APP_MODE!=='development'||!enabled(c.env))return failure(c,'not_found',404)
    const access=await session(c)
    if(!access)return failure(c,'unauthorized',401)
    const workspace=runtimeCampaignWorkspace.safeParse(c.req.param('workspaceId'))
    const mandate=delegationId.safeParse(c.req.param('mandateId'))
    const campaign=runtimeCampaignId.safeParse(c.req.param('campaignId'))
    const entry=runtimeCampaignId.safeParse(c.req.param('entryId'))
    if(!workspace.success||!mandate.success||!campaign.success||!entry.success)return failure(c,'not_found',404)
    if(new URL(c.req.url).searchParams.size)return failure(c,'invalid_request',400)
    c.set('supersessionScope',{...access,workspace:workspace.data,mandateId:mandate.data,campaignId:campaign.data,entryId:entry.data})
    await next()
  })
  const json=createMiddleware<SupersessionEnv>(async(c,next)=>{
    if(!sameOrigin(c))return failure(c,'forbidden',403)
    const type=c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()
    if(type!=='application/json')return failure(c,'invalid_request',400)
    await next()
  })
  const bounded=bodyLimit({maxSize:2_048,onError:c=>c.json({error:{code:'invalid_request'}},413,headers)})
  const query=(c:Context<SupersessionEnv>)=>{
    const selected=c.get('supersessionScope')
    return {...selected,repo:repository(c.env,selected.identity,selected.idHash,selected.mandateId)}
  }
  app.get(path+'/successor',authorize,async c=>{
    const selection=query(c)
    const read=await selection.repo.successor(selection.workspace,selection.campaignId,selection.entryId)
    if(read.status==='not_found')return failure(c,'not_found',404)
    if(read.status==='invalid_request')return failure(c,'invalid_request',400)
    return c.json(read.result,200,headers)
  })
  app.post(path+'/supersede',authorize,json,bounded,async c=>{
    const selection=query(c)
    const status=await selection.repo.supersede(selection.workspace,selection.campaignId,selection.entryId,await c.req.json().catch(()=>null))
    if(status==='invalid_request')return failure(c,'invalid_request',400)
    if(status==='not_found')return failure(c,'not_found',404)
    if(status==='conflict')return failure(c,'conflict',409)
    return c.json({status},status==='recorded'?201:200,headers)
  })
  return app
}
