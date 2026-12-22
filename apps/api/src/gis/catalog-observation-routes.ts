import {Hono} from 'hono'
import type {Context} from 'hono'
import {catalogObservationCommand,catalogObservationId,catalogObservationReceipt}
  from '../../../../packages/contracts/src/catalog-observation'
import {workspaceId} from '../../../../packages/contracts/src/agenda'
import {delegationId} from '../../../../packages/contracts/src/delegation'
import {accessIdentityAuth,sameOrigin,sessionId} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'
import {scopePostgres} from '../postgres/request-scope'
import {postgresCatalogObservations} from './postgres-catalog-observations'

const base='/api/v1/workspaces/:workspaceId/gis/:mandateId/catalog-observations'
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
type Db=QueryClient & TransactionClient
async function boundedJSON(request:Request) {
  const limit=1024
  if(Number(request.headers.get('Content-Length')??0)>limit)return {overflow:true} as const
  const stream=request.body?.getReader()
  if(!stream)return {overflow:false,value:null} as const
  const bytes=new Uint8Array(limit)
  let length=0
  try {
    for(;;) {
      const {done,value}=await stream.read()
      if(done)break
      if(length+value.byteLength>limit){
        void stream.cancel().catch(()=>undefined)
        return {overflow:true} as const
      }
      bytes.set(value,length)
      length+=value.byteLength
    }
    const value:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,length)))
    return {overflow:false,value} as const
  }catch{
    return {overflow:false,value:null} as const
  }finally{
    stream.releaseLock()
  }
}

/** Explicit server opt-in on the dedicated development staging profile only. */
export function catalogObservationRoutes(
  verify:AccessVerifier,database:(env:WorkerBindings)=>Db,enabled:(env:WorkerBindings)=>boolean=()=>false,
) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  app.notFound(c=>c.json({error:{code:'not_found'}},404,headers))
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,headers))
  async function scoped(c:Context<AccessEnv>) {
    if(c.env.APP_MODE!=='development'||!enabled(c.env))return c.json({error:{code:'not_found'}},404,headers)
    const token=sessionId(c)
    const access=token&&await session(c)
    if(!access||!token)return c.json({error:{code:'unauthorized'}},401,headers)
    const workspace=workspaceId.safeParse(c.req.param('workspaceId'))
    const mandate=delegationId.safeParse(c.req.param('mandateId'))
    if(!workspace.success||!mandate.success)return c.json({error:{code:'not_found'}},404,headers)
    return {workspace:workspace.data,mandateId:mandate.data,identity:access.identity,token}
  }
  const repo=(c:Context<AccessEnv>,a:Exclude<Awaited<ReturnType<typeof scoped>>,Response>)=>
    postgresCatalogObservations(scopePostgres(database(c.env),a.identity.subject,a.token,a.mandateId),
      {workspace:a.workspace,mandateId:a.mandateId,email:a.identity.email})
  const invalid=(c:Context<AccessEnv>)=>c.json({error:{code:'invalid_request'}},400,headers)

  app.get(base+'/:observationId',async c=>{
    const a=await scoped(c)
    if(a instanceof Response)return a
    if(new URL(c.req.url).searchParams.size)return invalid(c)
    const id=catalogObservationId.safeParse(c.req.param('observationId'))
    if(!id.success)return c.json({error:{code:'not_found'}},404,headers)
    const result=await repo(c,a).read(id.data)
    return result?c.json(result,200,headers):c.json({error:{code:'not_found'}},404,headers)
  })
  // Trusted release gate before a body is even read; no operation on an
  // unauthorized actor/workspace. JSON receipt is derived entirely in SQL.
  app.post(base,async c=>{
    const a=await scoped(c)
    if(a instanceof Response)return a
    if(!sameOrigin(c))return c.json({error:{code:'forbidden'}},403,headers)
    if(new URL(c.req.url).searchParams.size||c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()!=='application/json')
      return invalid(c)
    const input=await boundedJSON(c.req.raw)
    if(input.overflow)return c.json({error:{code:'payload_too_large'}},413,headers)
    const body=catalogObservationCommand.safeParse(input.value)
    if(!body.success)return invalid(c)
    const result=await repo(c,a).capture({...body.data,observationId:body.data.observationId.toLowerCase()})
    if(result.status==='not_found')return c.json({error:{code:'not_found'}},404,headers)
    if(result.status==='conflict')return c.json({error:{code:'conflict'}},409,headers)
    return c.json(catalogObservationReceipt.parse(result),result.status==='recorded'?201:200,headers)
  })
  return app
}
