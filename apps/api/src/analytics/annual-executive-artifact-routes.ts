import {API_V1,workspaceId} from '@ayn/contracts'
import {annualArtifactDraft,annualArtifactId,annualArtifactResponse,annualArtifactReview} from '../../../../packages/contracts/src/annual-executive-artifact'
import {Hono} from 'hono'
import {bodyLimit} from 'hono/body-limit'
import {createMiddleware} from 'hono/factory'
import {accessIdentityAuth,sameOrigin} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient} from '../access/postgres-delegation'
import {postgresAgendaActor} from '../agenda/postgres-agenda'
import type {WorkerBindings} from '../env'
import {annualExecutiveArtifactsFixture} from './annual-executive-artifacts'

type Env=AccessEnv & {Variables:{
  service:ReturnType<typeof annualExecutiveArtifactsFixture>;
  db:QueryClient;scope:[string,string,string,string,string,number];
}}
const headers={'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff'} as const
const invalid={error:{code:'invalid_request'}} as const
const missing={error:{code:'not_found'}} as const
const requestSql=postgresAgendaActor+`
  SELECT r.requested_at_ms::double precision
  FROM actor JOIN ayn_analytics_rehearsal.annual_review_requests r ON r.workspace_id=$4 AND r.artifact_id=$5
  WHERE r.requested_at_ms<=$6
`
const submitSql=postgresAgendaActor+`
  INSERT INTO ayn_analytics_rehearsal.annual_review_requests (workspace_id,artifact_id,requester,requested_at_ms)
  SELECT d.workspace_id,d.artifact_id,actor.subject,$6
  FROM actor JOIN ayn_analytics_rehearsal.annual_drafts d ON d.workspace_id=$4 AND d.artifact_id=$5
  WHERE actor.subject=d.creator AND d.created_at_ms<=$6
    AND NOT EXISTS (
      SELECT 1 FROM ayn_analytics_rehearsal.annual_reviews r
      WHERE r.workspace_id=d.workspace_id AND r.artifact_id=d.artifact_id
    )
  ON CONFLICT DO NOTHING RETURNING 1
`

/** Dev-only lifecycle adapter; explicitly opt in via a local synthetic bridge. */
export function annualExecutiveArtifactFixtureRoutes(verify:AccessVerifier,database:(env:WorkerBindings)=>QueryClient,now=Date.now) {
  const router=new Hono<Env>()
  const {session}=accessIdentityAuth(verify)
  const base=`${API_V1}/workspaces/:workspaceId/analytics/annual-executive-artifacts/:artifactId`
  const authorize=createMiddleware<Env>(async (context,next)=>{
    context.header('Cache-Control',headers['Cache-Control'])
    context.header('X-Content-Type-Options',headers['X-Content-Type-Options'])
    if(context.env.APP_MODE!=='development')return context.json(missing,404)
    if(context.req.method!=='GET'&&!sameOrigin(context))return context.json({error:{code:'forbidden'}},403)
    const actor=await session(context)
    if(!actor)return context.json({error:{code:'unauthorized'}},401)
    const scope=workspaceId.safeParse(context.req.param('workspaceId'))
    const artifact=annualArtifactId.safeParse(context.req.param('artifactId'))
    if(!scope.success||!artifact.success||!/^fixture-[a-z0-9-]{1,60}$/.test(scope.data)||new URL(context.req.url).searchParams.size)
      return context.json(invalid,400)
    const at=now()
    if(!Number.isSafeInteger(at)||at<946684800000||at>=4102444800000)return context.json({error:{code:'unavailable'}},503)
    const db=database(context.env)
    context.set('db',db)
    context.set('service',annualExecutiveArtifactsFixture(db,actor.identity,actor.idHash,scope.data,()=>at))
    context.set('scope',[actor.idHash,actor.identity.subject,actor.identity.email,scope.data,artifact.data,at])
    await next()
  })
  const bound=bodyLimit({maxSize:512,onError:context=>context.json(invalid,413,headers)})
  const jsonOnly=createMiddleware<Env>(async (context,next)=>{
    if(context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()!=='application/json')
      return context.json(invalid,415)
    await next()
  })
  const empty=createMiddleware<Env>(async (context,next)=>{
    if(context.req.raw.body!==null)return context.json(invalid,400)
    await next()
  })
  const requested=async ({db,scope}:Env['Variables'])=>(await db.query<{requested_at_ms:number}>(requestSql,scope)).rows[0]?.requested_at_ms??null
  const view=async (v:Env['Variables'])=>{
    const report=await v.service.read(v.scope[4])
    if(!report)return null
    const at=await requested(v)
    return annualArtifactResponse.parse({
      ...report,state:report.state==='draft'&&at!==null?'review_requested':report.state,
      requestedAt:at===null?null:new Date(at).toISOString(),
    })
  }
  router.onError((_error,context)=>context.json({error:{code:'unavailable'}},503,headers))
  router.notFound(context=>context.json(missing,404,headers))
  router.get(base,authorize,async context=>{
    const result=await view(context.var)
    return result?context.json(result):context.json(missing,404)
  })
  router.post(base+'/draft',authorize,bound,jsonOnly,async context=>{
    const input=await context.req.json().catch(()=>null)
    if(!annualArtifactDraft.safeParse(input).success)return context.json(invalid,400)
    if(!await context.var.service.draft(context.var.scope[4],input))return context.json(missing,404)
    return context.body(null,204)
  })
  router.post(base+'/request-review',authorize,empty,async context=>{
    const {db,scope}=context.var
    const inserted=await db.query(submitSql,scope)
    return inserted.rows.length===1?context.body(null,204):context.json(missing,404)
  })
  router.post(base+'/review',authorize,bound,jsonOnly,async context=>{
    const input=annualArtifactReview.safeParse(await context.req.json().catch(()=>null))
    if(!input.success)return context.json(invalid,400)
    if(await requested(context.var)===null||!await context.var.service.review(context.var.scope[4],input.data.decision))
      return context.json(missing,404)
    return context.body(null,204)
  })
  router.post(base+'/finalize',authorize,empty,async context=>{
    if(await requested(context.var)===null||!await context.var.service.finalize(context.var.scope[4]))
      return context.json(missing,404)
    return context.body(null,204)
  })
  return router
}
