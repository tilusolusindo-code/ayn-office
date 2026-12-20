import {API_V1,delegationId} from '@ayn/contracts'
import {annualCashQuery,annualCashResponse} from '../../../../packages/contracts/src/annual-cash'
import {Hono} from 'hono'
import {accessIdentityAuth} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'
import {postgresAnnualCash} from './postgres-annual-cash'

const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'} as const
const missing={error:{code:'not_found'}} as const

/** Disabled until both the caller-provided release gate and non-production
 * runtime are true. Database callback must bind the verified request session
 * and exact mandate using scopePostgres, never an administrative role. */
export function annualCashRoutes(
  verify:AccessVerifier, database:(env:WorkerBindings,mandateId:string)=>QueryClient,
  enabled:(env:WorkerBindings)=>boolean=()=>false,
) {
  const router=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  router.onError((_error,context)=>context.json({error:{code:'unavailable'}},503,headers))
  router.notFound(context=>context.json(missing,404,headers))
  router.get(`${API_V1}/finance/:mandateId/annual-cash`,async context=>{
    if(context.env.APP_MODE!=='development'||!enabled(context.env))return context.json(missing,404,headers)
    const actor=await session(context)
    if(!actor)return context.json({error:{code:'unauthorized'}},401,headers)
    const mandate=delegationId.safeParse(context.req.param('mandateId'))
    const query=annualCashQuery.safeParse(context.req.query())
    if(!mandate.success||!query.success)
      return context.json({error:{code:'invalid_request'}},400,headers)
    const includeReconciliation=query.data.includeReconciliation==='yes'
    if(new URL(context.req.url).searchParams.size!==(includeReconciliation?3:2))
      return context.json({error:{code:'invalid_request'}},400,headers)
    const result=await postgresAnnualCash(database(context.env,mandate.data),query.data.workspaceId,query.data.year,includeReconciliation)
    return result?context.json(annualCashResponse.parse(result),200,headers):context.json(missing,404,headers)
  })
  return router
}
