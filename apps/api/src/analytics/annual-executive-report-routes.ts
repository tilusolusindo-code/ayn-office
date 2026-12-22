import {API_V1,workspaceId} from '@ayn/contracts'
import {annualExecutiveReportQuery,annualExecutiveReportResponse} from '../../../../packages/contracts/src/annual-executive-report'
import {Hono} from 'hono'
import {accessIdentityAuth} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'
import {readAnnualExecutiveReportFixture} from './annual-executive-report-read'

/** Only a local fixture adapter; never mounted in the shared Worker. */
export function annualExecutiveReportFixtureRoutes(verify:AccessVerifier,database:(env:WorkerBindings)=>QueryClient,now=Date.now) {
  const router=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  const path=`${API_V1}/workspaces/:workspaceId/analytics/annual-executive-report`
  router.onError((_error,context)=>context.json({error:{code:'unavailable'}},503,{'Cache-Control':'no-store'}))
  router.get(path,async context=>{
    context.header('Cache-Control','no-store')
    if(context.env.APP_MODE!=='development')return context.json({error:{code:'not_found'}},404)
    const actor=await session(context)
    if(!actor)return context.json({error:{code:'unauthorized'}},401)
    const scope=workspaceId.safeParse(context.req.param('workspaceId'))
    const query=annualExecutiveReportQuery.safeParse(context.req.query())
    if(!scope.success||!query.success||new URL(context.req.url).searchParams.size!==2)
      return context.json({error:{code:'invalid_request'}},400)
    const view=await readAnnualExecutiveReportFixture(database(context.env),actor.identity,actor.idHash,scope.data,query.data,now())
    if(!view)return context.json({error:{code:'not_found'}},404)
    return context.json(annualExecutiveReportResponse.parse(view))
  })
  return router
}
