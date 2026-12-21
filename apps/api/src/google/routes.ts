import {
  API_V1, GOOGLE_COMPLETE_PATH, googleAgendaDecision, googleCalendarPage, googleCalendarSelection, googleImportQuery, googleImportSelection, googleOAuthComplete, workspaceId,
} from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import type { z } from 'zod'
import {recurringDayImportCommand,recurringDayWindowInput,recurringImportCommand,recurringPreviewInput,recurringSeriesDiscoveryInput} from '../../../../packages/contracts/src/google-recurring-import'
import { accessIdentityAuth, requireD1, sameOrigin, sessionId } from '../access/auth'
import type {AccessIdentity} from '../access/identity'
import type {WorkerBindings} from '../env'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import { createAccessVerifier } from '../access/identity'
import { hashToken, opaqueToken } from '../access/repository'
import { GoogleProviderError, googleClient, googleSettings } from './client'
import { googleTokenVault } from './crypto'
import { googleRepository } from './repository'
import { googleImportRepository } from './import-repository'
import { pullGoogleCalendar } from './import-service'
import { SeriesDiscoveryError } from './series-discovery'
import { DateOccurrenceError } from './date-occurrences'
import { TimedOccurrenceError } from './recurrence'
import type { TimedOccurrence } from './recurrence'
import type { recurringImportStore, RecurringDaySelection, RecurringSelection } from './recurring-import-rehearsal'

type DayOccurrence=Awaited<ReturnType<ReturnType<typeof googleClient>['allDayOccurrences']>>['occurrences'][number]

type GoogleEnv = AccessEnv & {
  Variables: { access: NonNullable<Awaited<ReturnType<ReturnType<typeof accessIdentityAuth>['session']>>>; workspace: string }
}
const base = `${API_V1}/workspaces/:workspaceId/integrations/google`
const refreshBinding = (subject: string, workspace: string) => ['google-refresh', subject, workspace] as const

interface GoogleRepositories {
  connection(env:WorkerBindings, identity:AccessIdentity, hash:string):ReturnType<typeof googleRepository>
  imports(env:WorkerBindings, identity:AccessIdentity, hash:string, workspace:string, calendarPin?:string):ReturnType<typeof googleImportRepository>
}

const d1Repositories:GoogleRepositories = {
  connection:(env,identity,hash)=>googleRepository(requireD1(env),identity,hash),
  imports:(env,identity,hash,workspace,calendarPin)=>googleImportRepository(requireD1(env),identity,hash,workspace,calendarPin),
}

export function googleRoutes(
  verifyAccess: AccessVerifier = createAccessVerifier(),
  request: typeof fetch = fetch,
  repositories:GoogleRepositories = d1Repositories,
  features: { timedRecurrencePreview?: boolean; recurringImport?: (env:WorkerBindings)=>ReturnType<typeof recurringImportStore>;
    recurringDayImport?: (env:WorkerBindings)=>ReturnType<typeof recurringImportStore> } = {},
) {
  const router = new Hono<GoogleEnv>()
  const { session } = accessIdentityAuth(verifyAccess)
  const authorized = createMiddleware<GoogleEnv>(async (context, next) => {
    const access = await session(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)
    context.set('access', access)
    await next()
  })

  const workspaceParam = createMiddleware<GoogleEnv>(async (context, next) => {
    const workspace = workspaceId.safeParse(context.req.param('workspaceId'))
    if (!workspace.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    context.set('workspace', workspace.data)
    await next()
  })

  const origin = createMiddleware<GoogleEnv>(async (context, next) => {
    if (!sameOrigin(context)) return context.json({ error: { code: 'forbidden' } }, 403)
    await next()
  })

  const json = createMiddleware<GoogleEnv>(async (context, next) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    await next()
  })

  const limit = bodyLimit({
    maxSize: 8192,
    onError: (context) => context.json({ error: { code: 'invalid_request' } }, 413),
  })

  router.onError((error, context) => {
    if (error instanceof TimedOccurrenceError || error instanceof DateOccurrenceError || error instanceof SeriesDiscoveryError) {
      if (error.reason === 'invalid_window') return context.json({ error: { code: 'invalid_request' } }, 400)
      if (error.reason === 'calendar_not_pinned' || error.reason === 'series_not_available' || error.reason === 'calendar_timezone_unsupported') {
        return context.json({ error: { code: 'not_found' } }, 404)
      }
    }
    if (error instanceof GoogleProviderError) {
      if (error.reason === 'reauthentication') return context.json({ error: { code: 'google_reauth' } }, 409)
      if (error.reason === 'access_denied') return context.json({ error: { code: 'forbidden' } }, 403)
      if (error.reason === 'rate_limited') {
        context.header('Retry-After', String(error.retryAfter))
        return context.json({ error: { code: 'rate_limited' } }, 429)
      }
    }
    return context.json({ error: { code: 'unavailable' } }, 503)
  })

  router.get(base, authorized, workspaceParam, async (context) => {
    const { access: { identity, idHash }, workspace } = context.var
    const connection = await repositories.connection(context.env, identity, idHash).status(workspace)
    if (!connection) return context.json({ error: { code: 'not_found' } }, 404)
    const settings = googleSettings(context.env, new URL(context.req.url).origin)
    if (!settings) return context.json({ status: 'unavailable' })
    if (connection.workspace_id === null) return context.json({ status: 'disconnected' })
    if (connection.workspace_id !== workspace) return context.json({ status: 'connected_elsewhere' })
    if (connection.revoking) return context.json({ status: 'revoking' })
    return context.json({
      status: 'connected',
      email: connection.google_email,
      calendar: connection.calendar_id && (!settings.allowedCalendarId || connection.calendar_id === settings.allowedCalendarId) ? {
        id: connection.calendar_id, name: connection.calendar_name, timeZone: connection.calendar_timezone,
      } : null,
    })
  })

  router.post(`${base}/start`, origin, authorized, workspaceParam, async (context) => {
    const { access: { identity, idHash }, workspace } = context.var
    const settings = googleSettings(context.env, new URL(context.req.url).origin)
    if (!settings) return context.json({ error: { code: 'unavailable' } }, 503)
    const repository = repositories.connection(context.env, identity, idHash)
    const status = await repository.status(workspace)
    if (!status) return context.json({ error: { code: 'not_found' } }, 404)
    if (status.workspace_id) return context.json({ error: { code: 'conflict' } }, 409)

    const state = opaqueToken()
    const verifier = opaqueToken()
    const stateHash = await hashToken(state)
    const vault = await googleTokenVault(settings.tokenKey)
    const sealed = await vault.seal(verifier, ['google-pkce', identity.subject, idHash, stateHash])
    if (!await repository.begin(workspace, stateHash, sealed, settings.redirect)) {
      return context.json({ error: { code: 'conflict' } }, 409)
    }
    return context.json({ url: await googleClient(settings, request).authorizationUrl(state, verifier) })
  })

  router.post(GOOGLE_COMPLETE_PATH, origin, authorized, json, limit, async (context) => {
    const { identity, idHash } = context.var.access
    const input = googleOAuthComplete.safeParse(await context.req.json().catch(() => null))
    if (!input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const settings = googleSettings(context.env, new URL(context.req.url).origin)
    if (!settings) return context.json({ error: { code: 'unavailable' } }, 503)

    const repository = repositories.connection(context.env, identity, idHash)
    const stateHash = await hashToken(input.data.state)
    const state = await repository.claim(stateHash, settings.redirect)
    if (!state) return context.json({ error: { code: 'invalid_request' } }, 400)
    const workspace = state.workspace_id
    try {
      const vault = await googleTokenVault(settings.tokenKey)
      const verifier = await vault.open(state.verifier_sealed, ['google-pkce', identity.subject, idHash, stateHash])
      const grant = await googleClient(settings, request).exchange(input.data.code, verifier)
      if (grant.email !== identity.email) return context.json({ error: { code: 'forbidden' } }, 403)
      const sealed = await vault.seal(grant.refresh, refreshBinding(identity.subject, workspace))
      const saved = await repository.save(workspace, stateHash, grant.googleSubject, grant.email, sealed)
      if (!saved) return context.json({ error: { code: 'conflict' } }, 409)
      return context.json({ workspaceId: saved.workspace_id })
    } finally {
      await repository.discardState(stateHash)
    }
  })

  router.get(`${base}/calendars`, authorized, workspaceParam, async (context) => {
    const { access: { identity, idHash }, workspace } = context.var
    const page = googleCalendarPage.safeParse(context.req.query())
    if (!page.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const settings = googleSettings(context.env, new URL(context.req.url).origin)
    if (!settings) return context.json({ error: { code: 'unavailable' } }, 503)
    const repository = repositories.connection(context.env, identity, idHash)
    const grant = await repository.grant(workspace)
    if (!grant) return context.json({ error: { code: 'not_found' } }, 404)
    const vault = await googleTokenVault(settings.tokenKey)
    const refresh = await vault.open(grant.refresh_sealed, refreshBinding(identity.subject, workspace))
    const calendars = await googleClient(settings, request).list(refresh, page.data.after)
    const current = await repository.grant(workspace)
    if (current?.refresh_sealed !== grant.refresh_sealed) {
      return context.json({ error: { code: 'not_found' } }, 404)
    }
    return context.json(calendars)
  })

  router.put(`${base}/calendar`, origin, authorized, workspaceParam, json, limit, async (context) => {
    const { access: { identity, idHash }, workspace } = context.var
    const input = googleCalendarSelection.safeParse(await context.req.json().catch(() => null))
    if (!input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const settings = googleSettings(context.env, new URL(context.req.url).origin)
    if (!settings) return context.json({ error: { code: 'unavailable' } }, 503)
    const repository = repositories.connection(context.env, identity, idHash)
    const grant = await repository.grant(workspace)
    if (!grant) return context.json({ error: { code: 'not_found' } }, 404)
    const vault = await googleTokenVault(settings.tokenKey)
    const refresh = await vault.open(grant.refresh_sealed, refreshBinding(identity.subject, workspace))
    const selected = await googleClient(settings, request).getOwned(refresh, input.data.id)
    if (!selected) return context.json({ error: { code: 'not_found' } }, 404)
    if (!await repository.select(workspace, grant.refresh_sealed, selected)) {
      return context.json({ error: { code: 'not_found' } }, 404)
    }
    return context.json(selected)
  })

  router.get(`${base}/changes`, authorized, workspaceParam, async (context) => {
    const { access: { identity, idHash }, workspace } = context.var
    const cursor = googleImportQuery.safeParse(context.req.query())
    if (!cursor.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const settings = googleSettings(context.env, new URL(context.req.url).origin)
    if (!settings) return context.json({ error: { code: 'unavailable' } }, 503)
    const page = await repositories.imports(context.env, identity, idHash, workspace, settings.allowedCalendarId).list(cursor.data)
    if (!page) return context.json({ error: { code: 'not_found' } }, 404)
    return context.json(page)
  })

  router.post(`${base}/changes/pull`, origin, authorized, workspaceParam, async (context) => {
    context.header('Cache-Control', 'no-store')
    const query = new URL(context.req.url).searchParams
    if (query.size && (query.size !== 1 || query.get('previewAllDay') !== 'yes')) {
      return context.json({ error: { code: 'invalid_request' } }, 400)
    }
    const { access: { identity, idHash }, workspace } = context.var
    const settings = googleSettings(context.env, new URL(context.req.url).origin)
    if (!settings) return context.json({ error: { code: 'unavailable' } }, 503)
    if (query.size === 1 && !settings.allowedCalendarId) {
      return context.json({ error: { code: 'calendar_pin_required' } }, 400)
    }
    const repository = repositories.imports(context.env, identity, idHash, workspace, settings.allowedCalendarId)
    const result = await pullGoogleCalendar(repository, settings, request, { subject: identity.subject, workspace }, query.size === 1)
    if (result.status === 'hidden') return context.json({ error: { code: 'not_found' } }, 404)
    if (result.status === 'limited') {
      context.header('Retry-After', String(result.seconds))
      return context.json({ error: { code: 'rate_limited' } }, 429)
    }
    return context.json(result)
  })

  async function recurringGrant(env:WorkerBindings,url:string,identity:AccessIdentity,idHash:string,workspace:string) {
    const settings = googleSettings(env,new URL(url).origin)
    if (!settings?.allowedCalendarId) return null
    const repository = repositories.connection(env,identity,idHash)
    const grant = await repository.grant(workspace)
    if (!grant || grant.calendar_id !== settings.allowedCalendarId || grant.google_email !== identity.email) return null
    const assertCurrentGrant = async () => {
      const current = await repository.grant(workspace)
      if (!current || current.calendar_id !== grant.calendar_id || current.sync_generation !== grant.sync_generation
        || current.google_subject !== grant.google_subject || current.google_email !== grant.google_email
        || current.refresh_sealed !== grant.refresh_sealed) throw new TimedOccurrenceError('series_not_available')
    }
    const vault = await googleTokenVault(settings.tokenKey)
    const refresh = await vault.open(grant.refresh_sealed, refreshBinding(identity.subject, workspace))
    return { client:googleClient(settings,request), refresh,assertCurrentGrant,
      googleSubject:grant.google_subject,calendarId:grant.calendar_id,generation:grant.sync_generation }
  }

  async function recurringWindow(env:WorkerBindings,url:string,identity:AccessIdentity,idHash:string,workspace:string,
    input:z.infer<typeof recurringPreviewInput>) {
    const grant=await recurringGrant(env,url,identity,idHash,workspace)
    if(!grant)return null
    const result=await grant.client.timedOccurrences(grant.refresh,grant.calendarId,input,grant.assertCurrentGrant)
    function id(item:TimedOccurrence) {
      return hashToken(JSON.stringify(['calendar-preview-v1',workspace,identity.subject,grant!.googleSubject,grant!.generation,item.key]))
    }
    function revision(item:Extract<TimedOccurrence,{status:'confirmed'}>) {
      return hashToken(JSON.stringify(['calendar-accept-v1',workspace,identity.subject,grant!.generation,
        input.seriesId,item.key,item.eventId,item.etag,item.title,item.startsAt,item.endsAt]))
    }
    const occurrences=[...result.occurrences].sort((a,b)=>a.originalStartAt.localeCompare(b.originalStartAt))
    return { source:{googleSubject:grant.googleSubject,calendarId:grant.calendarId,generation:grant.generation,
      seriesId:input.seriesId}, complete:result.complete,occurrences,id,revision,assertCurrentGrant:grant.assertCurrentGrant }
  }

  const localImport=(url:string,env:WorkerBindings,date=false)=>{
    const parsed=new URL(url)
    return env.APP_MODE==='development'&&parsed.protocol==='http:'
      && ['127.0.0.1','localhost','[::1]'].includes(parsed.hostname) ? (date?features.recurringDayImport:features.recurringImport)?.(env) : undefined
  }

  if (features.timedRecurrencePreview === true) router.post(`${base}/changes/recurring-preview`, origin, authorized, workspaceParam, json, limit, async context=>{
    context.header('Cache-Control','no-store')
    const {access:{identity,idHash},workspace}=context.var
    const input=recurringPreviewInput.safeParse(await context.req.json().catch(()=>null))
    if(!input.success)return context.json({error:{code:'invalid_request'}},400)
    const current=await recurringWindow(context.env,context.req.url,identity,idHash,workspace,input.data)
    if(!current)return context.json({error:{code:'not_found'}},404)
    const allowImport=Boolean(localImport(context.req.url,context.env))
    const occurrences=await Promise.all(current.occurrences.map(async item=>{
      const base={id:await current.id(item),originalStartAt:item.originalStartAt}
      return item.status==='cancelled'?{...base,status:item.status}:{
        ...base,status:item.status,title:item.title,startsAt:item.startsAt,endsAt:item.endsAt,
        ...(allowImport?{revision:await current.revision(item)}:{}),
      }
    }))
    await current.assertCurrentGrant()
    return context.json({occurrences,complete:current.complete})
  })

  if(features.recurringImport)router.post(`${base}/changes/recurring-import`, origin, authorized, workspaceParam, json, limit, async context=>{
    context.header('Cache-Control','no-store')
    const store=localImport(context.req.url,context.env)
    const token=sessionId(context)
    if(!store||!token)return context.json({error:{code:'not_found'}},404)
    const input=recurringImportCommand.safeParse(await context.req.json().catch(()=>null))
    if(!input.success)return context.json({error:{code:'invalid_request'}},400)
    const {access:{identity,idHash},workspace}=context.var
    const scope={workspace,subject:identity.subject,email:identity.email,token,mandateId:input.data.mandateId}
    if(!await store.allowed(scope))return context.json({error:{code:'not_found'}},404)
    const current=await recurringWindow(context.env,context.req.url,identity,idHash,workspace,input.data)
    if(!current)return context.json({error:{code:'not_found'}},404)
    if(!current.complete)return context.json({error:{code:'conflict'}},409)
    const selectable=new Map<string,RecurringSelection>()
    for(const item of current.occurrences){
      if(item.status!=='confirmed')continue
      const id=await current.id(item)
      selectable.set(id,{id,revision:await current.revision(item),eventId:item.eventId,etag:item.etag,title:item.title,
        originalMs:Date.parse(item.originalStartAt),startMs:Date.parse(item.startsAt),endMs:Date.parse(item.endsAt)})
    }
    const selected:RecurringSelection[]=[]
    for(const choice of input.data.selected){
      const latest=selectable.get(choice.id)
      if(!latest||latest.revision!==choice.revision)return context.json({error:{code:'conflict'}},409)
      selected.push(latest)
    }
    await current.assertCurrentGrant()
    const result=await store.accept(scope,current.source,selected)
    if(!result)return context.json({error:{code:'conflict'}},409)
    return context.json(result,result.entries.some(row=>row.status==='created')?201:200)
  })

  async function recurringDayWindow(env:WorkerBindings,url:string,identity:AccessIdentity,idHash:string,workspace:string,
    input:z.infer<typeof recurringDayWindowInput>) {
    const grant=await recurringGrant(env,url,identity,idHash,workspace)
    if(!grant)return null
    const result=await grant.client.allDayOccurrences(grant.refresh,grant.calendarId,input,grant.assertCurrentGrant)
    const source={googleSubject:grant.googleSubject,calendarId:grant.calendarId,generation:grant.generation,seriesId:input.seriesId}
    const id=(item:DayOccurrence)=>hashToken(JSON.stringify([
      'calendar-date-preview-v1',workspace,identity.subject,source.googleSubject,source.generation,item.key,
    ]))
    const revision=(item:Extract<DayOccurrence,{status:'confirmed'}>)=>hashToken(JSON.stringify([
      'calendar-date-accept-v1',workspace,identity.subject,source.generation,input.seriesId,item.key,item.eventId,
      item.etag,item.title,item.startDate,item.endDateExclusive,
    ]))
    const occurrences=[...result.occurrences].sort((a,b)=>a.originalStartDate.localeCompare(b.originalStartDate))
    return {source,id,revision,occurrences,complete:result.complete,assertCurrentGrant:grant.assertCurrentGrant}
  }

  if(features.recurringDayImport)router.post(`${base}/changes/series-discovery`, origin, authorized, workspaceParam, json, limit, async context=>{
    context.header('Cache-Control','no-store')
    if(!localImport(context.req.url,context.env,true))return context.json({error:{code:'not_found'}},404)
    const input=recurringSeriesDiscoveryInput.safeParse(await context.req.json().catch(()=>null))
    if(!input.success)return context.json({error:{code:'invalid_request'}},400)
    const {access:{identity,idHash},workspace}=context.var
    const grant=await recurringGrant(context.env,context.req.url,identity,idHash,workspace)
    if(!grant)return context.json({error:{code:'not_found'}},404)
    const result=await grant.client.recurringSeries(grant.refresh,grant.calendarId,input.data,grant.assertCurrentGrant)
    await grant.assertCurrentGrant()
    return context.json(result)
  })

  if(features.recurringDayImport)router.post(`${base}/changes/recurring-day-preview`, origin, authorized, workspaceParam, json, limit, async context=>{
    context.header('Cache-Control','no-store')
    if(!localImport(context.req.url,context.env,true))return context.json({error:{code:'not_found'}},404)
    const input=recurringDayWindowInput.safeParse(await context.req.json().catch(()=>null))
    if(!input.success)return context.json({error:{code:'invalid_request'}},400)
    const {access:{identity,idHash},workspace}=context.var
    const current=await recurringDayWindow(context.env,context.req.url,identity,idHash,workspace,input.data)
    if(!current)return context.json({error:{code:'not_found'}},404)
    const occurrences=await Promise.all(current.occurrences.map(async item=>{
      const base={id:await current.id(item),originalStartDate:item.originalStartDate}
      return item.status==='cancelled'?{...base,status:item.status}:{
        ...base,status:item.status,title:item.title,startDate:item.startDate,endDateExclusive:item.endDateExclusive,
        revision:await current.revision(item),
      }
    }))
    await current.assertCurrentGrant()
    return context.json({occurrences,complete:current.complete})
  })

  if(features.recurringDayImport)router.post(`${base}/changes/recurring-day-import`, origin, authorized, workspaceParam, json, limit, async context=>{
    context.header('Cache-Control','no-store')
    const store=localImport(context.req.url,context.env,true)
    const token=sessionId(context)
    if(!store||!token)return context.json({error:{code:'not_found'}},404)
    const input=recurringDayImportCommand.safeParse(await context.req.json().catch(()=>null))
    if(!input.success)return context.json({error:{code:'invalid_request'}},400)
    const {access:{identity,idHash},workspace}=context.var
    const scope={workspace,subject:identity.subject,email:identity.email,token,mandateId:input.data.mandateId}
    if(!await store.allowed(scope))return context.json({error:{code:'not_found'}},404)
    const current=await recurringDayWindow(context.env,context.req.url,identity,idHash,workspace,input.data)
    if(!current)return context.json({error:{code:'not_found'}},404)
    if(!current.complete)return context.json({error:{code:'conflict'}},409)
    const candidates=new Map<string,RecurringDaySelection>()
    for(const item of current.occurrences){
      if(item.status!=='confirmed')continue
      const id=await current.id(item)
      candidates.set(id,{id,revision:await current.revision(item),eventId:item.eventId,title:item.title,
        originalStartDate:item.originalStartDate,startDate:item.startDate,endDateExclusive:item.endDateExclusive})
    }
    const selected:RecurringDaySelection[]=[]
    for(const choice of input.data.selected){
      const latest=candidates.get(choice.id)
      if(!latest||latest.revision!==choice.revision)return context.json({error:{code:'conflict'}},409)
      selected.push(latest)
    }
    await current.assertCurrentGrant()
    const result=await store.acceptDays(scope,current.source,selected)
    if(!result)return context.json({error:{code:'conflict'}},409)
    return context.json(result,result.entries.some(row=>row.status==='created')?201:200)
  })

  router.post(`${base}/changes/import`, origin, authorized, workspaceParam, json, limit, async (context) => {
    const { access: { identity, idHash }, workspace } = context.var
    const choice = googleImportSelection.safeParse(await context.req.json().catch(() => null))
    if (!choice.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const settings = googleSettings(context.env, new URL(context.req.url).origin)
    if (!settings) return context.json({ error: { code: 'unavailable' } }, 503)
    const repository = repositories.imports(context.env, identity, idHash, workspace, settings.allowedCalendarId)
    const saved = await repository.importEvent(choice.data.id, choice.data.etag, crypto.randomUUID())
    if (!saved) return context.json({ error: { code: 'conflict' } }, 409)
    return context.json({ agendaId: saved.agendaId }, saved.created ? 201 : 200)
  })

  router.post(`${base}/changes/reconcile`, origin, authorized, workspaceParam, json, limit, async (context) => {
    const { access: { identity, idHash }, workspace } = context.var
    const choice = googleAgendaDecision.safeParse(await context.req.json().catch(() => null))
    if (!choice.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const settings = googleSettings(context.env, new URL(context.req.url).origin)
    if (!settings) return context.json({ error: { code: 'unavailable' } }, 503)
    const repository = repositories.imports(context.env, identity, idHash, workspace, settings.allowedCalendarId)
    const result = await repository.decide(choice.data)
    if (!result) return context.json({ error: { code: 'conflict' } }, 409)
    return context.json({ agendaId: result.agenda_id })
  })

  router.delete(base, origin, authorized, workspaceParam, async (context) => {
    const { access: { identity, idHash }, workspace } = context.var
    const settings = googleSettings(context.env, new URL(context.req.url).origin)
    if (!settings) return context.json({ error: { code: 'unavailable' } }, 503)
    const repository = repositories.connection(context.env, identity, idHash)
    const grant = await repository.claimRevocation(workspace)
    if (!grant) {
      const status = await repository.status(workspace)
      if (!status || (status.workspace_id && status.workspace_id !== workspace)) {
        return context.json({ error: { code: 'not_found' } }, 404)
      }
      if (status.workspace_id) return context.json({ error: { code: 'conflict' } }, 409)
      return context.body(null, 204)
    }
    try {
      const vault = await googleTokenVault(settings.tokenKey)
      const refresh = await vault.open(grant.refresh_sealed, refreshBinding(identity.subject, workspace))
      await googleClient(settings, request).revoke(refresh)
      await repository.finishRevocation(workspace, grant.refresh_sealed, grant.revocation_claimed_at)
      return context.body(null, 204)
    } catch (error) {
      await repository.retryRevocation(workspace, grant.refresh_sealed, grant.revocation_claimed_at)
      throw error
    }
  })

  return router
}
