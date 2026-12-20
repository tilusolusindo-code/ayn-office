import {
  API_V1, GOOGLE_COMPLETE_PATH, googleAgendaDecision, googleCalendarId, googleCalendarInstant, googleCalendarPage, googleCalendarSelection, googleImportQuery, googleImportSelection, googleOAuthComplete, workspaceId,
} from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'
import { accessIdentityAuth, requireD1, sameOrigin } from '../access/auth'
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
import { TimedOccurrenceError } from './recurrence'

type GoogleEnv = AccessEnv & {
  Variables: { access: NonNullable<Awaited<ReturnType<ReturnType<typeof accessIdentityAuth>['session']>>>; workspace: string }
}
const base = `${API_V1}/workspaces/:workspaceId/integrations/google`
const recurringPreviewInput = z.strictObject({ seriesId: googleCalendarId, from: googleCalendarInstant, toExclusive: googleCalendarInstant })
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
  features: { timedRecurrencePreview?: boolean } = {},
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
    if (error instanceof TimedOccurrenceError) {
      if (error.reason === 'invalid_window') return context.json({ error: { code: 'invalid_request' } }, 400)
      if (error.reason === 'calendar_not_pinned' || error.reason === 'series_not_available') {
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

  if (features.timedRecurrencePreview === true) router.post(`${base}/changes/recurring-preview`, origin, authorized, workspaceParam, json, limit, async (context) => {
    context.header('Cache-Control', 'no-store')
    const { access: { identity, idHash }, workspace } = context.var
    const input = recurringPreviewInput.safeParse(await context.req.json().catch(() => null))
    if (!input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const settings = googleSettings(context.env, new URL(context.req.url).origin)
    if (!settings?.allowedCalendarId) return context.json({ error: { code: 'not_found' } }, 404)
    const repository = repositories.connection(context.env, identity, idHash)
    const grant = await repository.grant(workspace)
    if (!grant || grant.calendar_id !== settings.allowedCalendarId || grant.google_email !== identity.email) {
      return context.json({ error: { code: 'not_found' } }, 404)
    }
    const assertCurrentGrant = async () => {
      const current = await repository.grant(workspace)
      if (!current || current.calendar_id !== grant.calendar_id || current.sync_generation !== grant.sync_generation
        || current.google_subject !== grant.google_subject || current.google_email !== grant.google_email
        || current.refresh_sealed !== grant.refresh_sealed) throw new TimedOccurrenceError('series_not_available')
    }
    const vault = await googleTokenVault(settings.tokenKey)
    const refresh = await vault.open(grant.refresh_sealed, refreshBinding(identity.subject, workspace))
    const result = await googleClient(settings, request).timedOccurrences(refresh, grant.calendar_id, input.data, assertCurrentGrant)
    const ordered = [...result.occurrences].sort((a, b) => a.originalStartAt.localeCompare(b.originalStartAt))
    const occurrences = await Promise.all(ordered.map(async (item) => {
      const id = await hashToken(JSON.stringify(['calendar-preview-v1', workspace, identity.subject, grant.google_subject, grant.sync_generation, item.key]))
      const base = { id, originalStartAt: item.originalStartAt }
      return item.status === 'cancelled' ? { ...base, status: item.status } : {
        ...base, status: item.status, title: item.title, startsAt: item.startsAt, endsAt: item.endsAt,
      }
    }))
    await assertCurrentGrant()
    return context.json({ occurrences, complete: result.complete })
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
