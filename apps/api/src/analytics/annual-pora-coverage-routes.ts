import {Hono} from 'hono'
import {workspaceId} from '../../../../packages/contracts/src/agenda'
import {annualPoraBookQuery,annualPoraBookResponse} from '../../../../packages/contracts/src/annual-pora-book-comparison'
import {accessIdentityAuth,sessionId} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'
import {scopePostgres} from '../postgres/request-scope'
import {postgresAnnualPoraCoverage} from './postgres-annual-pora-coverage'

const path='/api/v1/workspaces/:workspaceId/analytics/annual-pora-coverage'
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'} as const
const missing={error:{code:'not_found'}} as const

/** Default off. An explicit native PostgreSQL staging profile must opt in. */
export function annualPoraCoverageRoutes(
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
    const scope=workspaceId.safeParse(c.req.param('workspaceId'))
    const params=new URL(c.req.url).searchParams
    const query=annualPoraBookQuery.safeParse(Object.fromEntries(params))
    if(!scope.success||!query.success||params.size!==(query.data.afterStartMs===undefined?2:4)+(query.data.evidence?1:0)+(query.data.periods?1:0)+(query.data.comparison?1:0))
      return c.json({error:{code:'invalid_request'}},400,headers)
    const db=scopePostgres(database(c.env),access.identity.subject,token,query.data.mandateId)
    const {year,afterStartMs,afterId}=query.data
    const cursor=afterStartMs!==undefined&&afterId!==undefined?{afterStartMs,afterId}:undefined
    const result=await postgresAnnualPoraCoverage(db,scope.data,year,now(),access.identity.email,cursor,query.data.evidence==='finance',query.data.periods==='activity',query.data.periods==='observed',query.data.comparison==='book')
    return result?c.json(annualPoraBookResponse.parse(result),200,headers):c.json(missing,404,headers)
  })
  return app
}
