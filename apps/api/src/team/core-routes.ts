import {delegationId,delegationScopesQuery,teamChecklistCreate,teamChecklistChange,teamChecklistItemId,
  teamTaskCreate,teamTaskId,teamTasksQuery,teamTaskTransition,teamTaskView} from '@ayn/contracts'
import {Hono} from 'hono'
import {bodyLimit} from 'hono/body-limit'
import {createMiddleware} from 'hono/factory'
import {accessIdentityAuth,requireD1,sameOrigin} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {AccessIdentity} from '../access/identity'
import type {WorkerBindings} from '../env'
import {teamRepository} from './repository'

type Repository = Pick<ReturnType<typeof teamRepository>,'members'|'tasks'|'create'|'transition'|'addChecklistItem'|'changeChecklistItem'> & {
  task?(id:string):Promise<ReturnType<typeof teamTaskView.parse>|null>
}
type TeamEnv=AccessEnv & {Variables:{team:Repository}}
const base='/api/v1/team/:mandateId'

export function teamCoreRoutes(
  verify:AccessVerifier,
  repository:(env:WorkerBindings,identity:AccessIdentity,hash:string,mandate:string)=>Repository =
    (env,identity,hash,mandate)=>teamRepository(requireD1(env),identity,hash,mandate),
) {
  const router=new Hono<TeamEnv>()
  const {session}=accessIdentityAuth(verify)
  const authorize=createMiddleware<TeamEnv>(async(context,next)=>{
    if (context.req.method!=='GET'&&!sameOrigin(context)) return context.json({error:{code:'forbidden'}},403)
    const access=await session(context)
    if (!access) return context.json({error:{code:'unauthorized'}},401)
    const mandate=delegationId.safeParse(context.req.param('mandateId'))
    if (!mandate.success) return context.json({error:{code:'invalid_request'}},400)
    context.set('team',repository(context.env,access.identity,access.idHash,mandate.data))
    await next()
  })
  const limit=bodyLimit({maxSize:10000,onError:context=>context.json({error:{code:'invalid_request'}},413)})

  router.get(base + '/members', authorize, async (context) => {
    const query = delegationScopesQuery.safeParse(context.req.query())
    if (!query.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.team.members(query.data.after)
    return result ? context.json(result) : context.json({ error: { code: 'not_found' } }, 404)
  })

  router.get(base + '/tasks', authorize, async (context) => {
    const query = teamTasksQuery.safeParse(context.req.query())
    if (!query.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.team.tasks(query.data)
    return result ? context.json(result) : context.json({ error: { code: 'not_found' } }, 404)
  })

  router.get(base + '/tasks/:id', authorize, async (context) => {
    context.header('Cache-Control','no-store')
    const id=teamTaskId.safeParse(context.req.param('id'))
    if(!id.success||new URL(context.req.url).searchParams.size)return context.json({error:{code:'invalid_request'}},400)
    const result=await context.var.team.task?.(id.data)
    return result?context.json(result):context.json({error:{code:'not_found'}},404)
  })

  router.post(base + '/tasks', authorize, limit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const input = teamTaskCreate.safeParse(await context.req.json().catch(() => null))
    if (!input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.team.create(input.data)
    if (result === 'created' || result === 'replayed') return context.json({ id: input.data.id }, result === 'created' ? 201 : 200)
    return context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })

  router.patch(base + '/tasks/:id', authorize, limit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const id = teamTaskId.safeParse(context.req.param('id'))
    const input = teamTaskTransition.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.team.transition(id.data, input.data)
    if (result === 'updated') return context.body(null, 204)
    return context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })

  router.post(base + '/tasks/:id/checklist', authorize, limit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const id = teamTaskId.safeParse(context.req.param('id'))
    const input = teamChecklistCreate.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.team.addChecklistItem(id.data, input.data)
    if (result === 'created') return context.json({ id: input.data.id }, 201)
    return context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })

  router.patch(base + '/tasks/:id/checklist/:itemId', authorize, limit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const id = teamTaskId.safeParse(context.req.param('id'))
    const item = teamChecklistItemId.safeParse(context.req.param('itemId'))
    const input = teamChecklistChange.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !item.success || !input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.team.changeChecklistItem(id.data, item.data, input.data)
    if (result === 'updated') return context.body(null, 204)
    return context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })

  return router
}
