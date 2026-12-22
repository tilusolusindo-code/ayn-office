import { delegationId, letterArchive, letterAssign, letterAssigneesQuery, letterCreate, letterId, letterQuery } from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { accessIdentityAuth, requireD1, sameOrigin } from '../access/auth'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import { createAccessVerifier } from '../access/identity'
import type { AccessIdentity } from '../access/identity'
import type { WorkerBindings } from '../env'
import { secretariatRepository } from './repository'

type Env = AccessEnv & { Variables: { secretariat: ReturnType<typeof secretariatRepository> } }
const base = '/api/v1/secretariat/:mandateId'
const invalid = {error:{code:'invalid_request'}}
const missing = {error:{code:'not_found'}}

export function secretariatLetterRoutes(
  verify:AccessVerifier = createAccessVerifier(),
  repository:(env:WorkerBindings,identity:AccessIdentity,hash:string,mandate:string)=>ReturnType<typeof secretariatRepository> =
    (env,identity,hash,mandate)=>secretariatRepository(requireD1(env),identity,hash,mandate),
) {
  const router = new Hono<Env>()
  const {session} = accessIdentityAuth(verify)
  const authorize = createMiddleware<Env>(async (context,next) => {
    if (context.req.method !== 'GET' && !sameOrigin(context)) return context.json({error:{code:'forbidden'}},403)
    const access = await session(context)
    if (!access) return context.json({error:{code:'unauthorized'}},401)
    const mandate = delegationId.safeParse(context.req.param('mandateId'))
    if (!mandate.success) return context.json(invalid,400)
    context.set('secretariat',repository(context.env,access.identity,access.idHash,mandate.data))
    await next()
  })
  const limit = bodyLimit({maxSize:12000,onError:(context)=>context.json(invalid,413)})
  const jsonOnly = createMiddleware<Env>(async (context,next) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return context.json(invalid,415)
    await next()
  })
  router.get(base + '/letters',authorize,async (context)=>{
    const input = letterQuery.safeParse(context.req.query())
    if (!input.success) return context.json(invalid,400)
    const page = await context.var.secretariat.letters(input.data.after)
    return page?context.json(page):context.json(missing,404)
  })
  router.get(base + '/assignees',authorize,async (context)=>{
    const input = letterAssigneesQuery.safeParse(context.req.query())
    if (!input.success) return context.json(invalid,400)
    const page = await context.var.secretariat.assignees(input.data.after)
    return page?context.json(page):context.json(missing,404)
  })
  router.post(base + '/letters',authorize,limit,jsonOnly,async (context)=>{
    const input = letterCreate.safeParse(await context.req.json().catch(()=>null))
    if (!input.success) return context.json(invalid,400)
    const result = await context.var.secretariat.create(input.data)
    return result==='created'||result==='replayed'?context.json({id:input.data.id},result==='created'?201:200)
      :context.json({error:{code:result}},result==='conflict'?409:404)
  })
  router.post(base + '/letters/:id/assign',authorize,limit,jsonOnly,async (context)=>{
    const id = letterId.safeParse(context.req.param('id'))
    const input = letterAssign.safeParse(await context.req.json().catch(()=>null))
    if (!id.success || !input.success) return context.json(invalid,400)
    const result = await context.var.secretariat.assign(id.data,input.data)
    return result==='updated'?context.body(null,204):context.json({error:{code:result}},result==='conflict'?409:404)
  })
  router.post(base + '/letters/:id/archive',authorize,limit,jsonOnly,async (context)=>{
    const id = letterId.safeParse(context.req.param('id'))
    const input = letterArchive.safeParse(await context.req.json().catch(()=>null))
    if (!id.success || !input.success) return context.json(invalid,400)
    const result = await context.var.secretariat.archive(id.data,input.data.version)
    return result==='updated'?context.body(null,204):context.json({error:{code:result}},result==='conflict'?409:404)
  })
  return router
}
