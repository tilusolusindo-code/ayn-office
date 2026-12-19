import { committeeDivisionCreate, committeeDivisionUpdate, committeeDivisionsQuery, committeeInvitationCreate, committeeMembersQuery, delegationId, poraEventCreate, poraEventsQuery, poraEventUpdate, poraId, poraProgramCreate, poraProgramsQuery, poraProgramUpdate } from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { accessIdentityAuth, requireD1, sameOrigin } from '../access/auth'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import { createAccessVerifier } from '../access/identity'
import type {AccessIdentity} from '../access/identity'
import type {WorkerBindings} from '../env'
import { poraRepository } from './repository'
import { committeeRepository } from './committee-repository'
import { delegationRepository } from '../access/delegation-repository'

type Repositories = {
  pora:ReturnType<typeof poraRepository>
  committee:ReturnType<typeof committeeRepository>
  delegation:Pick<ReturnType<typeof delegationRepository>,'issue'>
}
type RepositoryFactory=(env:WorkerBindings,identity:AccessIdentity,hash:string,mandate:string)=>Repositories
type PoraEnv=AccessEnv & {Variables:Repositories}

const d1Repositories:RepositoryFactory=(env,identity,hash,mandate)=>{
  const db=requireD1(env)
  return {pora:poraRepository(db,identity,hash,mandate),committee:committeeRepository(db,identity,hash,mandate),
    delegation:delegationRepository(db,identity,hash,mandate)}
}
const base = '/api/v1/pora/:mandateId'
const divisions = base + '/events/:id/committee/divisions'
const invalid = { error: { code: 'invalid_request' } }
const missing = { error: { code: 'not_found' } }

export function poraRoutes(
  verify:AccessVerifier=createAccessVerifier(),
  repositories:RepositoryFactory=d1Repositories,
) {
  const router = new Hono<PoraEnv>()
  const { session } = accessIdentityAuth(verify)
  const authorize = createMiddleware<PoraEnv>(async (context, next) => {
    if (context.req.method !== 'GET' && !sameOrigin(context)) return context.json({ error: { code: 'forbidden' } }, 403)
    const access = await session(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)
    const mandate = delegationId.safeParse(context.req.param('mandateId'))
    if (!mandate.success) return context.json(invalid, 400)
    const sources=repositories(context.env,access.identity,access.idHash,mandate.data)
    context.set('pora',sources.pora)
    context.set('committee',sources.committee)
    context.set('delegation',sources.delegation)
    await next()
  })
  const jsonLimit = bodyLimit({ maxSize: 12000, onError: (context) => context.json(invalid, 413) })
  const jsonOnly = createMiddleware<PoraEnv>(async (context, next) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return context.json(invalid, 415)
    await next()
  })

  router.get(base + '/programs', authorize, async (context) => {
    const input = poraProgramsQuery.safeParse(context.req.query())
    if (!input.success) return context.json(invalid, 400)
    const page = await context.var.pora.programs(input.data.after)
    return page ? context.json(page) : context.json(missing, 404)
  })
  router.get(base + '/events', authorize, async (context) => {
    const input = poraEventsQuery.safeParse(context.req.query())
    if (!input.success) return context.json(invalid, 400)
    const page = await context.var.pora.events(input.data)
    return page ? context.json(page) : context.json(missing, 404)
  })
  router.get(divisions, authorize, async (context) => {
    const event = poraId.safeParse(context.req.param('id'))
    const input = committeeDivisionsQuery.safeParse(context.req.query())
    if (!event.success || !input.success) return context.json(invalid, 400)
    const page = await context.var.committee.divisions(event.data, input.data.after)
    return page ? context.json(page) : context.json(missing, 404)
  })
  router.post(divisions, authorize, jsonLimit, jsonOnly, async (context) => {
    const event = poraId.safeParse(context.req.param('id'))
    const input = committeeDivisionCreate.safeParse(await context.req.json().catch(() => null))
    if (!event.success || !input.success) return context.json(invalid, 400)
    const result = await context.var.committee.createDivision(event.data, input.data)
    return result === 'created' || result === 'replayed' ? context.json({ id: input.data.id }, result === 'created' ? 201 : 200)
      : context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })
  router.patch(divisions + '/:divisionId', authorize, jsonLimit, jsonOnly, async (context) => {
    const event = poraId.safeParse(context.req.param('id'))
    const division = delegationId.safeParse(context.req.param('divisionId'))
    const input = committeeDivisionUpdate.safeParse(await context.req.json().catch(() => null))
    if (!event.success || !division.success || !input.success) return context.json(invalid, 400)
    const result = await context.var.committee.updateDivision(event.data, division.data, input.data)
    return result === 'updated' ? context.body(null, 204) : context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })
  router.get(base + '/events/:id/committee/members', authorize, async (context) => {
    const event = poraId.safeParse(context.req.param('id'))
    const input = committeeMembersQuery.safeParse(context.req.query())
    if (!event.success || !input.success) return context.json(invalid, 400)
    const page = await context.var.committee.members(event.data, input.data)
    return page ? context.json(page) : context.json(missing, 404)
  })
  router.get(base + '/events/:id/committee/history', authorize, async (context) => {
    const event = poraId.safeParse(context.req.param('id'))
    const input = committeeDivisionsQuery.safeParse(context.req.query())
    if (!event.success || !input.success) return context.json(invalid, 400)
    const page = await context.var.committee.history(event.data, input.data.after)
    return page ? context.json(page) : context.json(missing, 404)
  })
  router.post(base + '/events/:id/committee/invitations', authorize, jsonLimit, jsonOnly, async (context) => {
    const event = poraId.safeParse(context.req.param('id'))
    const input = committeeInvitationCreate.safeParse(await context.req.json().catch(() => null))
    if (!event.success || !input.success) return context.json(invalid, 400)
    const role = await context.var.committee.invitationRole(event.data)
    if (!role) return context.json(missing, 404)
    const { email, membershipExpiresAt, divisionId } = input.data
    if ((role === 'division_lead') !== (divisionId !== null)) return context.json(invalid, 400)
    const invitation = await context.var.delegation.issue({
      email, membershipExpiresAt, role, scopeId: role === 'event_lead' ? event.data : divisionId,
    }, event.data)
    return invitation ? context.json(invitation, 201) : context.json({ error: { code: 'conflict' } }, 409)
  })
  router.post(base + '/programs', authorize, jsonLimit, jsonOnly, async (context) => {
    const input = poraProgramCreate.safeParse(await context.req.json().catch(() => null))
    if (!input.success) return context.json(invalid, 400)
    const result = await context.var.pora.createProgram(input.data)
    return result === 'created' || result === 'replayed' ? context.json({ id: input.data.id }, result === 'created' ? 201 : 200)
      : context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })
  router.patch(base + '/programs/:id', authorize, jsonLimit, jsonOnly, async (context) => {
    const id = poraId.safeParse(context.req.param('id'))
    const input = poraProgramUpdate.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !input.success) return context.json(invalid, 400)
    const result = await context.var.pora.updateProgram(id.data, input.data)
    return result === 'updated' ? context.body(null, 204) : context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })
  router.post(base + '/events', authorize, jsonLimit, jsonOnly, async (context) => {
    const input = poraEventCreate.safeParse(await context.req.json().catch(() => null))
    if (!input.success) return context.json(invalid, 400)
    const result = await context.var.pora.createEvent(input.data)
    return result === 'created' || result === 'replayed' ? context.json({ id: input.data.id }, result === 'created' ? 201 : 200)
      : context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })
  router.patch(base + '/events/:id', authorize, jsonLimit, jsonOnly, async (context) => {
    const id = poraId.safeParse(context.req.param('id'))
    const input = poraEventUpdate.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !input.success) return context.json(invalid, 400)
    const result = await context.var.pora.updateEvent(id.data, input.data)
    return result === 'updated' ? context.body(null, 204) : context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })
  return router
}
