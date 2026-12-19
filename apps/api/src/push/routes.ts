import { pushBrowserSubscription,pushClickQuery,pushDemoDevice,pushDemoPath,pushDemoPreferences } from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { accessIdentityAuth,requireD1,sameOrigin } from '../access/auth'
import type { AccessEnv,AccessVerifier } from '../access/auth'
import { createAccessVerifier } from '../access/identity'
import type { AccessIdentity } from '../access/identity'
import type { WorkerBindings } from '../env'
import { approvedPushEndpoint,webPushKeys } from './web-transport'
import { pushDemoRepository,pushSimulationEnabled } from './repository'

type Env=AccessEnv&{Variables:{store:ReturnType<typeof pushDemoRepository>}}
const invalid={error:{code:'invalid_request'}}
const missing={error:{code:'not_found'}}
export function pushDemoRoutes(
  verify:AccessVerifier=createAccessVerifier(),
  repository:(env:WorkerBindings,identity:AccessIdentity,hash:string)=>ReturnType<typeof pushDemoRepository> =
    (env,identity,hash)=>pushDemoRepository(requireD1(env),identity,hash),
) {
  const router=new Hono<Env>()
  const {session}=accessIdentityAuth(verify)
  const guard=createMiddleware<Env>(async(context,next)=>{
    if (!pushSimulationEnabled(context.env)) return context.json(missing,404)
    if (context.req.method!=='GET'&&!sameOrigin(context)) return context.json({error:{code:'forbidden'}},403)
    const current=await session(context)
    if (!current) return context.json({error:{code:'unauthorized'}},401)
    context.set('store',repository(context.env,current.identity,current.idHash))
    await next()
  })
  const limit=bodyLimit({maxSize:2048,onError:context=>context.json(invalid,413)})
  const json=createMiddleware<Env>(async(context,next)=>{
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()!=='application/json') return context.json(invalid,415)
    await next()
  })
  router.post(pushDemoPath+'/open',guard,limit,json,async context=>{
    const input=pushClickQuery.safeParse(await context.req.json().catch(()=>null))
    if (!input.success) return context.json(invalid,400)
    const result=await context.var.store.resolveClick(input.data.tag)
    return result?context.json(result):context.json(missing,404)
  })
  router.get(pushDemoPath+'/device',guard,async context=>{
    const input=pushDemoDevice.safeParse(context.req.query())
    if (!input.success) return context.json(invalid,400)
    const result=await context.var.store.status(input.data.deviceId)
    return result?context.json(result):context.json(missing,404)
  })
  router.put(pushDemoPath+'/device',guard,limit,json,async context=>{
    const input=pushDemoDevice.safeParse(await context.req.json().catch(()=>null))
    if (!input.success) return context.json(invalid,400)
    const saved=await context.var.store.enable(input.data.deviceId)
    return saved==='blocked'?context.json(missing,404):context.body(null,204)
  })
  router.delete(pushDemoPath+'/device',guard,limit,json,async context=>{
    const input=pushDemoDevice.safeParse(await context.req.json().catch(()=>null))
    if (!input.success) return context.json(invalid,400)
    if (!await context.var.store.disable(input.data.deviceId)) return context.json(missing,404)
    return context.body(null,204)
  })
  router.put(pushDemoPath+'/preferences',guard,limit,json,async context=>{
    const input=pushDemoPreferences.safeParse(await context.req.json().catch(()=>null))
    if (!input.success) return context.json(invalid,400)
    if (!await context.var.store.preferences(input.data)) return context.json(missing,404)
    return context.body(null,204)
  })
  router.get(pushDemoPath+'/browser',guard,async context=>{
    const config=webPushKeys(context.env)
    if (!config) return context.json(missing,404)
    const input=pushDemoDevice.safeParse(context.req.query())
    if (!input.success) return context.json(invalid,400)
    const linked=await context.var.store.browserLinked(input.data.deviceId)
    return linked!==null?context.json({publicKey:config.publicKey,linked}):context.json(missing,404)
  })
  router.put(pushDemoPath+'/browser',guard,limit,json,async context=>{
    if (!webPushKeys(context.env)) return context.json(missing,404)
    const input=pushBrowserSubscription.safeParse(await context.req.json().catch(()=>null))
    if (!input.success||!approvedPushEndpoint(input.data.endpoint)
      || (input.data.expirationTime!==null&&input.data.expirationTime<=Date.now())) return context.json(invalid,400)
    if (!await context.var.store.browserSubscribe(input.data)) return context.json(missing,404)
    return context.body(null,204)
  })
  // Revocation remains possible when the network transport flag is turned off.
  router.delete(pushDemoPath+'/browser',guard,limit,json,async context=>{
    const input=pushDemoDevice.safeParse(await context.req.json().catch(()=>null))
    if (!input.success) return context.json(invalid,400)
    if (!await context.var.store.browserDisable(input.data.deviceId)) return context.json(missing,404)
    return context.body(null,204)
  })
  return router
}
