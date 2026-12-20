import {Hono} from 'hono'
import {executiveBriefingQuery,executiveBriefingResponse} from '../../../../packages/contracts/src/executive-briefing'
import {accessIdentityAuth,sessionId} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'
import {postgresExecutiveBriefing} from './postgres-executive-briefing'

/** One current, mandate-scoped statement against the actual PostgreSQL policies; not a historical snapshot or KPI. */
export function executiveBriefingFixtureRoutes(
  verify:AccessVerifier,database:(env:WorkerBindings)=>QueryClient & TransactionClient,now=Date.now,
) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,{'Cache-Control':'no-store'}))
  app.get('/api/v1/workspaces/:workspaceId/analytics/briefing',async c=>{
    c.header('Cache-Control','no-store')
    const workspace=c.req.param('workspaceId')
    if(c.env.APP_MODE!=='development'||!/^fixture-[a-z0-9-]{1,60}$/.test(workspace))
      return c.json({error:{code:'not_found'}},404)
    const actor=await session(c)
    if(!actor)return c.json({error:{code:'unauthorized'}},401)
    const query=executiveBriefingQuery.safeParse(c.req.query())
    if(!query.success||new URL(c.req.url).searchParams.size!==1)
      return c.json({error:{code:'invalid_request'}},400)
    const instant=now()
    const mandate=query.data.mandateId
    const result=await postgresExecutiveBriefing(database(c.env),{...actor,sessionToken:sessionId(c)},workspace,mandate,instant)
    if(!result)return c.json({error:{code:'not_found'}},404)
    return c.json(executiveBriefingResponse.parse({...result,synthetic:true}))
  })
  return app
}
