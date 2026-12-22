import { Hono } from 'hono'
import { workspaceId } from '../../../../packages/contracts/src/agenda'
import { executiveBriefingQuery, executiveBriefingRuntimeResponse } from '../../../../packages/contracts/src/executive-briefing'
import {divisionOperationalKpiResponse,operationalKpiQuery,operationalKpiResponse} from '../../../../packages/contracts/src/operational-kpis'
import { accessIdentityAuth, sessionId } from '../access/auth'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import type { QueryClient, TransactionClient } from '../access/postgres-delegation'
import type { WorkerBindings } from '../env'
import {postgresOperationalKpis} from './postgres-operational-kpis'
import { postgresExecutiveBriefing } from './postgres-executive-briefing'

/** Runtime route; mounted explicitly only on the authorized PostgreSQL Worker profile. */
export function executiveBriefingRoutes(
  verify: AccessVerifier, database: (env: WorkerBindings) => QueryClient & TransactionClient, now = Date.now,
) {
  const app = new Hono<AccessEnv>()
  const { session } = accessIdentityAuth(verify)
  app.onError((_error, c) => c.json({ error: { code: 'unavailable' } }, 503, { 'Cache-Control': 'no-store' }))
  app.get('/api/v1/workspaces/:workspaceId/analytics/briefing', async c => {
    c.header('Cache-Control', 'no-store')
    const actor = await session(c)
    if (!actor) return c.json({ error: { code: 'unauthorized' } }, 401)
    const scope = workspaceId.safeParse(c.req.param('workspaceId'))
    const query = executiveBriefingQuery.safeParse(c.req.query())
    if (!scope.success || !query.success || new URL(c.req.url).searchParams.size !== 1)
      return c.json({ error: { code: 'invalid_request' } }, 400)
    const result = await postgresExecutiveBriefing(database(c.env), {
      ...actor, sessionToken: sessionId(c),
    }, scope.data, query.data.mandateId, now())
    if (!result) return c.json({ error: { code: 'not_found' } }, 404)
    return c.json(executiveBriefingRuntimeResponse.parse({ ...result, synthetic: false }))
  })
  for(const [path,mode,response] of [
    ['operational-kpis','office',operationalKpiResponse],
    ['division-operational-kpis','division',divisionOperationalKpiResponse],
  ] as const)app.get('/api/v1/workspaces/:workspaceId/analytics/'+path,async c=>{
    c.header('Cache-Control','private, no-store')
    if(c.env.APP_MODE!=='development'||c.env.ENABLE_POSTGRES_STAGING_V33!=='true')
      return c.json({error:{code:'not_found'}},404)
    const token=sessionId(c),actor=token&&await session(c)
    if(!token||!actor)return c.json({error:{code:'unauthorized'}},401)
    const workspace=workspaceId.safeParse(c.req.param('workspaceId'))
    const params=new URL(c.req.url).searchParams
    const scoped=operationalKpiQuery.safeParse(Object.fromEntries(params))
    if(!workspace.success||!scoped.success||params.size!==3)return c.json({error:{code:'invalid_request'}},400)
    const result=await postgresOperationalKpis(database(c.env),{...actor,sessionToken:token},workspace.data,scoped.data,now(),mode)
    return result?c.json(response.parse(result)):c.json({error:{code:'not_found'}},404)
  })
  return app
}
