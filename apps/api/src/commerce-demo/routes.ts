import { delegationId,demoCheckout,demoGift } from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { accessIdentityAuth,requireD1,sameOrigin } from '../access/auth'
import type { AccessEnv,AccessVerifier } from '../access/auth'
import { createAccessVerifier } from '../access/identity'
import type { AccessIdentity } from '../access/identity'
import type { WorkerBindings } from '../env'
import { commerceDemoRepository } from './repository'

type Env=AccessEnv&{Variables:{commerce:ReturnType<typeof commerceDemoRepository>}}
const base='/api/v1/commerce-demo/:mandateId'
const missing={error:{code:'not_found'}}
const invalid={error:{code:'invalid_request'}}

export function commerceDemoRoutes(
  verify:AccessVerifier=createAccessVerifier(),
  repository:(env:WorkerBindings,identity:AccessIdentity,hash:string,mandate:string)=>ReturnType<typeof commerceDemoRepository> =
    (env,identity,hash,mandate)=>commerceDemoRepository(requireD1(env),identity,hash,mandate),
) {
  const router=new Hono<Env>()
  const {session}=accessIdentityAuth(verify)
  const authorize=createMiddleware<Env>(async(context,next)=>{
    if (context.env.APP_MODE!=='development'||context.env.ENABLE_DEMO!=='true') return context.json(missing,404)
    if (context.req.method!=='GET'&&!sameOrigin(context)) return context.json({error:{code:'forbidden'}},403)
    const current=await session(context)
    if (!current) return context.json({error:{code:'unauthorized'}},401)
    const mandate=delegationId.safeParse(context.req.param('mandateId'))
    if (!mandate.success) return context.json(invalid,400)
    context.set('commerce',repository(context.env,current.identity,current.idHash,mandate.data))
    await next()
  })
  const limit=bodyLimit({maxSize:4096,onError:context=>context.json(invalid,413)})
  const jsonOnly=createMiddleware<Env>(async(context,next)=>{
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()!=='application/json') return context.json(invalid,415)
    await next()
  })
  router.get(base,authorize,async context=>{
    const page=await context.var.commerce.dashboard()
    return page?context.json(page):context.json(missing,404)
  })
  router.post(base+'/gifts',authorize,limit,jsonOnly,async context=>{
    const input=demoGift.safeParse(await context.req.json().catch(()=>null))
    if (!input.success) return context.json(invalid,400)
    const result=await context.var.commerce.issue(input.data)
    return result==='created'||result==='replayed'?context.json({id:input.data.id},result==='created'?201:200)
      :context.json({error:{code:result}},result==='conflict'?409:404)
  })
  router.post(base+'/orders',authorize,limit,jsonOnly,async context=>{
    const input=demoCheckout.safeParse(await context.req.json().catch(()=>null))
    if (!input.success) return context.json(invalid,400)
    const result=await context.var.commerce.checkout(input.data)
    if ('order' in result) return context.json(result.order,result.state==='created'?201:200)
    return context.json({error:{code:result.state}},result.state==='conflict'?409:404)
  })
  return router
}
