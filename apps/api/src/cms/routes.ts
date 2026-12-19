import { cmsCreate, cmsDecision, cmsEdit, cmsId, cmsQuery, cmsSubmit, delegationId, publicSnapshot } from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { accessIdentityAuth, requireD1, sameOrigin } from '../access/auth'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import { createAccessVerifier } from '../access/identity'
import type { AccessIdentity } from '../access/identity'
import type { WorkerBindings } from '../env'
import { cmsRepository } from './repository'

const demoAllowed=(env:AccessEnv['Bindings'])=>env.APP_MODE==='development'&&env.ENABLE_DEMO==='true'

type Env = AccessEnv & {Variables:{cms:ReturnType<typeof cmsRepository>}}
const base = '/api/v1/cms/:mandateId/drafts'
const invalid = {error:{code:'invalid_request'}}
const missing = {error:{code:'not_found'}}

export function cmsRoutes(
  verify:AccessVerifier=createAccessVerifier(),
  repository:(env:WorkerBindings,identity:AccessIdentity,hash:string,mandate:string)=>ReturnType<typeof cmsRepository> =
    (env,identity,hash,mandate)=>cmsRepository(requireD1(env),identity,hash,mandate),
) {
  const router = new Hono<Env>()
  const {session} = accessIdentityAuth(verify)
  const authorize = createMiddleware<Env>(async(context,next)=>{
    if (context.req.method!=='GET' && !sameOrigin(context)) return context.json({error:{code:'forbidden'}},403)
    const access = await session(context)
    if (!access) return context.json({error:{code:'unauthorized'}},401)
    const mandate = delegationId.safeParse(context.req.param('mandateId'))
    if (!mandate.success) return context.json(invalid,400)
    context.set('cms',repository(context.env,access.identity,access.idHash,mandate.data))
    await next()
  })
  const limit=bodyLimit({maxSize:33000,onError:context=>context.json(invalid,413)})
  const jsonOnly=createMiddleware<Env>(async(context,next)=>{
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()!=='application/json') return context.json(invalid,415)
    await next()
  })
  router.get(base,authorize,async context=>{
    const input=cmsQuery.safeParse(context.req.query())
    if (!input.success) return context.json(invalid,400)
    const page=await context.var.cms.list(input.data.after,demoAllowed(context.env))
    return page?context.json(page):context.json(missing,404)
  })
  router.post(base,authorize,limit,jsonOnly,async context=>{
    const input=cmsCreate.safeParse(await context.req.json().catch(()=>null))
    if (!input.success) return context.json(invalid,400)
    const result=await context.var.cms.create(input.data)
    return result==='created'||result==='replayed'?context.json({id:input.data.id},result==='created'?201:200)
      :context.json({error:{code:result}},result==='conflict'?409:404)
  })
  router.patch(base+'/:id',authorize,limit,jsonOnly,async context=>{
    const id=cmsId.safeParse(context.req.param('id'))
    const input=cmsEdit.safeParse(await context.req.json().catch(()=>null))
    if (!id.success||!input.success) return context.json(invalid,400)
    const result=await context.var.cms.change(id.data,{kind:'edit',input:input.data})
    return result==='updated'?context.body(null,204):context.json({error:{code:result}},result==='conflict'?409:404)
  })
  router.post(base+'/:id/submit',authorize,limit,jsonOnly,async context=>{
    const id=cmsId.safeParse(context.req.param('id'))
    const input=cmsSubmit.safeParse(await context.req.json().catch(()=>null))
    if (!id.success||!input.success) return context.json(invalid,400)
    const result=await context.var.cms.change(id.data,{kind:'submit',version:input.data.version})
    return result==='updated'?context.body(null,204):context.json({error:{code:result}},result==='conflict'?409:404)
  })
  router.post(base+'/:id/decision',authorize,limit,jsonOnly,async context=>{
    const id=cmsId.safeParse(context.req.param('id'))
    const input=cmsDecision.safeParse(await context.req.json().catch(()=>null))
    if (!id.success||!input.success) return context.json(invalid,400)
    const result=await context.var.cms.change(id.data,{kind:'decide',input:input.data})
    return result==='updated'?context.body(null,204):context.json({error:{code:result}},result==='conflict'?409:404)
  })
  const demoOnly=createMiddleware<Env>(async (context,next)=>{
    if (!demoAllowed(context.env)) return context.json(missing,404)
    await next()
  })
  router.post(base+'/:id/export-demo',demoOnly,authorize,limit,jsonOnly,async context=>{
    const id=cmsId.safeParse(context.req.param('id'))
    const input=cmsSubmit.safeParse(await context.req.json().catch(()=>null))
    if (!id.success||!input.success) return context.json(invalid,400)
    const row=await context.var.cms.exportSnapshot(id.data,input.data.version)
    if (!row) return context.json(missing,404)
    const snapshot=publicSnapshot.parse({schema:1,...row})
    context.header('Content-Disposition',`attachment; filename="ayn-snapshot-${snapshot.slug}.json"`)
    return context.json(snapshot)
  })
  return router
}
