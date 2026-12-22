import {Hono} from 'hono'
import {geographicReplayRecorded,geographicReplayRequest} from '../../../../packages/contracts/src/geographic-replay-operator'
import {versionedGisFixtureId} from '../../../../packages/contracts/src/versioned-gis-fixture'
import {accessIdentityAuth,sameOrigin} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient} from '../access/postgres-delegation'
import {persistFixtureGeographicReplay} from './fixture-geographic-replay-snapshot'

const base='/api/v1/workspaces/:workspaceId/gis/fixture/:mandateId/replays'
const headers={'Cache-Control':'no-store'}
const maxBytes=2048
async function requestJson(request:Request) {
  if(Number(request.headers.get('Content-Length')??0)>maxBytes)return {status:'too_large'} as const
  const reader=request.body?.getReader()
  if(!reader)return {status:'invalid'} as const
  const bytes=new Uint8Array(maxBytes)
  let size=0
  try {
    for(;;){
      const {done,value}=await reader.read()
      if(done)break
      if(size+value.byteLength>maxBytes){
        void reader.cancel().catch(()=>undefined)
        return {status:'too_large'} as const
      }
      bytes.set(value,size)
      size+=value.byteLength
    }
    const value:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size)))
    return {status:'ok',value} as const
  } catch {
    return {status:'invalid'} as const
  } finally {
    reader.releaseLock()
  }
}

/**
 * Explicit local operator opt-in, separate from the read bridge. No Worker
 * entrypoint or schedule may mount it. Persists derived fixture data only.
 */
export function geographicReplayOperatorFixtureRoutes(verify:AccessVerifier,db:QueryClient) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  app.notFound(c=>c.json({error:{code:'not_found'}},404,headers))
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,headers))
  app.post(base,async c=>{
    if(c.env.APP_MODE!=='development')return c.notFound()
    const access=await session(c)
    if(!access)return c.json({error:{code:'unauthorized'}},401,headers)
    if(!sameOrigin(c))return c.json({error:{code:'forbidden'}},403,headers)
    const workspace=versionedGisFixtureId.safeParse(c.req.param('workspaceId'))
    const mandate=versionedGisFixtureId.safeParse(c.req.param('mandateId'))
    if(!workspace.success||!mandate.success)return c.notFound()
    if(new URL(c.req.url).searchParams.size)return c.json({error:{code:'invalid_request'}},400,headers)
    if(c.req.header('Content-Type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/json')
      return c.json({error:{code:'unsupported_media_type'}},415,headers)
    const body=await requestJson(c.req.raw)
    if(body.status==='too_large')return c.json({error:{code:'payload_too_large'}},413,headers)
    const q=geographicReplayRequest.safeParse(body.status==='ok'?body.value:undefined)
    if(!q.success)return c.json({error:{code:'invalid_request'}},400,headers)
    const result=await persistFixtureGeographicReplay(db,{...access,workspaceId:workspace.data,mandateId:mandate.data},q.data)
    if(result.status==='not_available')return c.notFound()
    if(result.status==='invalid_request')return c.json({error:{code:'invalid_request'}},400,headers)
    if(result.status==='source_conflict')return c.json({error:{code:'source_conflict'}},409,headers)
    return c.json(geographicReplayRecorded.parse({
      synthetic:true,status:result.status,requestId:result.snapshot.requestId,
    }),result.status==='recorded'?201:200,headers)
  })
  return app
}
