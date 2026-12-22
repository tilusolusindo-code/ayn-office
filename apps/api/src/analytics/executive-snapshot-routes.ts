import {API_V1,executiveSnapshotQuery,executiveSnapshotResponse,executiveSnapshotStatus,workspaceId} from '@ayn/contracts'
import {executiveSnapshotSourceDiagnosis} from '../../../../packages/contracts/src/executive-snapshot-source'
import {readVerifiedFixtureAgenda} from './synthetic-agenda-pipeline'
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
  for(const kind of ['snapshot','status','source'] as const)router.get(path+({
    snapshot:'',status:'/status',source:'/status/source',
  }[kind]),async context=>{
    context.header('Cache-Control','no-store')
    if(context.env.APP_MODE!=='development')return context.json({error:{code:'not_found'}},404)
    const actor=await session(context)
    if(!actor)return context.json({error:{code:'unauthorized'}},401)
    const scope=workspaceId.safeParse(context.req.param('workspaceId'))
    const query=executiveSnapshotQuery.safeParse(context.req.query())
    if(!scope.success||!query.success||new URL(context.req.url).searchParams.size!==2)return context.json({error:{code:'invalid_request'}},400)
    const checkedAt=now()
    const db=database(context.env)
    const view=await readExecutiveSnapshotFixture(db,actor.identity,actor.idHash,scope.data,query.data,checkedAt)
    if(!view||(kind==='snapshot'&&!view.snapshot))return context.json({error:{code:'not_found'}},404)
    if(kind==='source'){
      const observedAt=new Date(checkedAt).toISOString()
      const source=view.status.state==='waiting_for_snapshot'?await readVerifiedFixtureAgenda(db,{
        synthetic:true,workspaceId:scope.data,businessDate:query.data.date,metricVersion:query.data.metricVersion,runAt:observedAt,
      }):null
      const reason=source?source.status==='verified'?'ready_not_captured':source.status:
        view.status.state==='not_due'?'not_due':'already_captured'
      return context.json(executiveSnapshotSourceDiagnosis.parse({
        businessDate:query.data.date,metricVersion:query.data.metricVersion,timezone:'Asia/Jakarta',
        synthetic:true,observedAt,reason,
      }))
    }
    return context.json(kind==='status'?executiveSnapshotStatus.parse(view.status):executiveSnapshotResponse.parse(view.snapshot))
  })
  return router
}
