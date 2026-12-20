import {API_V1,executiveSnapshotQuery,executiveSnapshotResponse,executiveSnapshotStatus,workspaceId} from '@ayn/contracts'
import {Hono} from 'hono'
import {accessIdentityAuth} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'
import {readExecutiveSnapshotFixture} from './executive-snapshot-read'

/** Candidate fixture adapter. No shared staging or production router mounts it. */
export function executiveSnapshotFixtureRoutes(verify:AccessVerifier,database:(env:WorkerBindings)=>QueryClient,now=Date.now) {
  const router=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  const path=`${API_V1}/workspaces/:workspaceId/analytics/executive-snapshot`
  router.onError((_error,context)=>context.json({error:{code:'unavailable'}},503,{'Cache-Control':'no-store'}))
  for(const status of [false,true])router.get(path+(status?'/status':''),async context=>{
    context.header('Cache-Control','no-store')
    if(context.env.APP_MODE!=='development')return context.json({error:{code:'not_found'}},404)
    const actor=await session(context)
    if(!actor)return context.json({error:{code:'unauthorized'}},401)
    const scope=workspaceId.safeParse(context.req.param('workspaceId'))
    const query=executiveSnapshotQuery.safeParse(context.req.query())
    if(!scope.success||!query.success||new URL(context.req.url).searchParams.size!==2)return context.json({error:{code:'invalid_request'}},400)
    const view=await readExecutiveSnapshotFixture(database(context.env),actor.identity,actor.idHash,scope.data,query.data,now())
    if(!view||(!status&&!view.snapshot))return context.json({error:{code:'not_found'}},404)
    return context.json(status?executiveSnapshotStatus.parse(view.status):executiveSnapshotResponse.parse(view.snapshot))
  })
  return router
}
