import {Hono} from 'hono'
import {workspaceId} from '../../../../packages/contracts/src/agenda'
import {nativeSnapshotReadinessQuery,nativeSnapshotReadinessResponse} from '../../../../packages/contracts/src/native-snapshot-readiness'
import {accessIdentityAuth,sessionId} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'
import {scopePostgres} from '../postgres/request-scope'
import {postgresNativeSnapshotReadiness} from './postgres-native-snapshot-readiness'

const path='/api/v1/workspaces/:workspaceId/analytics/native-snapshot-readiness'
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'} as const
const missing={error:{code:'not_found'}} as const

/** Native operator observation only. No publish/snapshot endpoint or job. */
export function nativeSnapshotReadinessRoutes(
  verify:AccessVerifier,database:(env:WorkerBindings)=>QueryClient&TransactionClient,
  enabled:(env:WorkerBindings)=>boolean=()=>false,now=Date.now,
) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,headers))
  app.notFound(c=>c.json(missing,404,headers))
  app.get(path,async c=>{
    if(c.env.APP_MODE!=='development'||!enabled(c.env))return c.json(missing,404,headers)
    const token=sessionId(c),access=token&&await session(c)
    if(!token||!access)return c.json({error:{code:'unauthorized'}},401,headers)
    const workspace=workspaceId.safeParse(c.req.param('workspaceId'))
    const params=new URL(c.req.url).searchParams
    const query=nativeSnapshotReadinessQuery.safeParse(Object.fromEntries(params))
    if(!workspace.success||!query.success||params.size!==2)
      return c.json({error:{code:'invalid_request'}},400,headers)
    const db=scopePostgres(database(c.env),access.identity.subject,token,query.data.mandateId)
    const state=await postgresNativeSnapshotReadiness(db,workspace.data,access.identity.email,query.data.date,now())
    return state?c.json(nativeSnapshotReadinessResponse.parse(state),200,headers):c.json(missing,404,headers)
  })
  return app
}
