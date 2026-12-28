import {Hono} from 'hono'
import type {Context} from 'hono'
import {workspaceId} from '../../../../packages/contracts/src/agenda'
import {delegationId} from '../../../../packages/contracts/src/delegation'
import {gisGeometryId} from '../../../../packages/contracts/src/gis-geometry'
import {accessIdentityAuth,sameOrigin,sessionId} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'
import {scopePostgres} from '../postgres/request-scope'
import {GisGeometryError,postgresGisGeometry} from './postgres-gis-geometry'

type Db=QueryClient & TransactionClient
const base='/api/v1/workspaces/:workspaceId/gis/:mandateId/datasets/:datasetId/versions/:versionId/geometry'
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}
const maxBytes=5*1024*1024
async function boundedJSON(request:Request) {
  const declared=Number(request.headers.get('Content-Length')??0)
  if(Number.isFinite(declared)&&declared>maxBytes)return {overflow:true} as const
  const reader=request.body?.getReader()
  if(!reader)return {overflow:false,value:null} as const
  const chunks:Uint8Array[]=[];let size=0
  try {
    for(;;) {
      const {done,value}=await reader.read()
      if(done)break
      size+=value.byteLength
      if(size>maxBytes){void reader.cancel().catch(()=>undefined);return {overflow:true} as const}
      chunks.push(value)
    }
    const bytes=new Uint8Array(size);let offset=0
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
    return {overflow:false,value:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))} as const
  } catch {return {overflow:false,value:null} as const}
  finally {reader.releaseLock()}
}

/** Registry-backed geometry API. Development-only and release-off by default. */
export function gisGeometryRoutes(
  verify:AccessVerifier,database:(env:WorkerBindings)=>Db,enabled:(env:WorkerBindings)=>boolean=()=>false,
  ingestEnabled:(env:WorkerBindings)=>boolean=()=>false,
) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  app.notFound(c=>c.json({error:{code:'not_found'}},404,headers))
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,headers))
  async function actor(c:Context<AccessEnv>,operation:'read'|'ingest'='read') {
    const operationEnabled=operation==='ingest'?ingestEnabled(c.env):enabled(c.env)
    if(c.env.APP_MODE!=='development'||!operationEnabled)return c.json({error:{code:'not_found'}},404,headers)
    const token=sessionId(c);const access=token&&await session(c)
    if(!token||!access)return c.json({error:{code:'unauthorized'}},401,headers)
    const workspace=workspaceId.safeParse(c.req.param('workspaceId'))
    const mandate=delegationId.safeParse(c.req.param('mandateId'))
    const dataset=gisGeometryId.safeParse(c.req.param('datasetId'))
    const version=gisGeometryId.safeParse(c.req.param('versionId'))
    if(!workspace.success||!mandate.success||!dataset.success||!version.success)
      return c.json({error:{code:'not_found'}},404,headers)
    return {workspaceId:workspace.data,mandateId:mandate.data,datasetId:dataset.data,
      versionId:version.data,identity:access.identity,token}
  }
  const repo=(c:Context<AccessEnv>,a:Exclude<Awaited<ReturnType<typeof actor>>,Response>)=>
    postgresGisGeometry(scopePostgres(database(c.env),a.identity.subject,a.token,a.mandateId))
  const handleError=(c:Context<AccessEnv>,error:unknown)=>{
    if(error instanceof GisGeometryError) {
      const status=error.code==='invalid_geometry'?422:error.code==='conflict'?409:error.code==='unavailable'?503:404
      return c.json({error:{code:error.code}},status,headers)
    }
    return c.json({error:{code:'unavailable'}},503,headers)
  }

  app.post(base,async c=>{
    const a=await actor(c,'ingest');if(a instanceof Response)return a
    if(!sameOrigin(c))return c.json({error:{code:'forbidden'}},403,headers)
    if(new URL(c.req.url).searchParams.size||c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()!=='application/json')
      return c.json({error:{code:'invalid_request'}},400,headers)
    const input=await boundedJSON(c.req.raw)
    if(input.overflow)return c.json({error:{code:'payload_too_large'}},413,headers)
    try {
      const result=await repo(c,a).ingest({workspaceId:a.workspaceId,datasetId:a.datasetId,
        versionId:a.versionId,payload:input.value})
      return c.json(result,result.status==='stored'?201:200,headers)
    } catch(error){return handleError(c,error)}
  })
  app.get(base,async c=>{
    const a=await actor(c);if(a instanceof Response)return a
    if(new URL(c.req.url).searchParams.size)return c.json({error:{code:'invalid_request'}},400,headers)
    try {
      const result=await repo(c,a).read({workspaceId:a.workspaceId,mandateId:a.mandateId,
        datasetId:a.datasetId,versionId:a.versionId})
      return c.json(result,200,headers)
    } catch(error){return handleError(c,error)}
  })
  app.all(base+'/*',c=>c.json({error:{code:'not_found'}},404,headers))
  return app
}
