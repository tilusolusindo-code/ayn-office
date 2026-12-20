import {API_V1,agendaAnalyticsQuery,workspaceId} from '@ayn/contracts'
import {Hono} from 'hono'
import {accessIdentityAuth} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'
import {postgresAgendaAnalytics} from './postgres-agenda-analytics'

export function agendaAnalyticsRoutes(verify:AccessVerifier,database:(env:WorkerBindings)=>QueryClient) {
  const router=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  router.get(`${API_V1}/workspaces/:workspaceId/analytics/agenda`,async context=>{
    context.header('Cache-Control','no-store')
    const actor=await session(context)
    if (!actor) return context.json({error:{code:'unauthorized'}},401)
    const workspace=workspaceId.safeParse(context.req.param('workspaceId'))
    const url=new URL(context.req.url)
    const query=agendaAnalyticsQuery.safeParse(context.req.query())
    if (!workspace.success||!query.success||url.searchParams.size!==2) return context.json({error:{code:'invalid_request'}},400)
    const result=await postgresAgendaAnalytics(database(context.env),actor.identity,actor.idHash,workspace.data,query.data)
    return result ? context.json(result) : context.json({error:{code:'not_found'}},404)
  })
  return router
}
