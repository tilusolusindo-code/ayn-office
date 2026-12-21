import { googleCalendarOption, googleCalendarId } from '@ayn/contracts'
import type { WorkerBindings } from '../env'
import { POSTGRES_STAGING_ORIGIN } from '../postgres-staging-origin'
import { pkceChallenge } from './crypto'
import { validGoogleCalendarPin } from './calendar-pin'
import { readTimedGoogleOccurrences } from './recurrence'
import { DateOccurrenceError, readAllDayGoogleOccurrences } from './date-occurrences'
import { discoverGoogleSeries } from './series-discovery'

export const googleRequestTimeoutMs = 7_000

export const scopes = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events.owned',
] as const

export function googleSettings(bindings: WorkerBindings, origin: string) {
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: secret,
    GOOGLE_REDIRECT_URI: redirect, GOOGLE_TOKEN_KEY: tokenKey, GOOGLE_ALLOWED_CALENDAR_ID: allowedCalendarId } = bindings
  if (!clientId || !secret || !redirect || !tokenKey || !/^[A-Za-z0-9_-]{43}$/.test(tokenKey)) return
  const expected = new URL('/', origin)
  const stagingEnabled = bindings.ENABLE_POSTGRES_STAGING_GOOGLE === 'true'
  if (expected.origin === POSTGRES_STAGING_ORIGIN && !stagingEnabled) return
  if ((allowedCalendarId !== undefined || stagingEnabled) && !validGoogleCalendarPin(allowedCalendarId)) return
  if (redirect !== expected.href) return
  if (expected.protocol !== 'https:'
    && !(bindings.APP_MODE === 'development'
      && expected.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(expected.hostname))) return
  return { clientId, secret, redirect, tokenKey, ...(allowedCalendarId === undefined ? {} : { allowedCalendarId }) }
}

export type GoogleSettings = NonNullable<ReturnType<typeof googleSettings>>
const calendarApi = 'https://www.googleapis.com/calendar/v3/users/me/calendarList'
const tokenEndpoint = 'https://oauth2.googleapis.com/token'

interface TokenBody {
  access_token?: string
  refresh_token?: string
  scope?: string
  expires_in?: number
}

export class GoogleProviderError extends Error {
  constructor(readonly reason: 'reauthentication' | 'access_denied' | 'unavailable' | 'rate_limited',
    readonly retryAfter = 60) {
    super('Google provider request failed')
  }
}

async function checkQuota(response: Response) {
  if (response.status === 403) {
    const body = await response.clone().json().catch(() => null) as { error?: { errors?: { reason?: string }[] } } | null
    if (!body?.error?.errors?.some(({ reason }) => ['rateLimitExceeded', 'userRateLimitExceeded', 'quotaExceeded'].includes(reason ?? ''))) return
  } else if (response.status !== 429) return

  const header = response.headers.get('Retry-After')
  const seconds = header && /^\d+$/.test(header) ? Number(header)
    : header ? Math.ceil((Date.parse(header) - Date.now()) / 1000) : NaN
  throw new GoogleProviderError('rate_limited', Number.isFinite(seconds) ? Math.max(60, Math.min(seconds, 86400)) : 60)
}

export class GoogleSyncCursorExpired extends Error {}

export function googleClient(settings: GoogleSettings, request: typeof fetch) {
  const pin = settings.allowedCalendarId
  const permittedCalendar = (id: string) => pin === undefined || pin === id
  const requirePermittedCalendar = (id: string) => {
    if (!permittedCalendar(id)) throw new GoogleProviderError('access_denied')
  }
  const refreshed = new Map<string, { token: string; expiresAt: number }>()

  async function send(url: string, init: RequestInit = {}) {
    const response = await request(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(googleRequestTimeoutMs) })
    if (response.status >= 300 && response.status < 400) throw new GoogleProviderError('unavailable')
    await checkQuota(response)
    return response
  }

  function form(params: Record<string, string>): RequestInit {
    return { method: 'POST', body: new URLSearchParams(params) }
  }

  function bearer(token: string): RequestInit {
    return { headers: { Authorization: `Bearer ${token}` } }
  }

  async function token(params: Record<string, string>) {
    const response = await send(tokenEndpoint, form({
      ...params, client_id: settings.clientId, client_secret: settings.secret,
    }))
    if (!response.ok) {
      const body = response.status === 400 ? await response.json().catch(() => null) as { error?: unknown } | null : null
      if (body?.error === 'invalid_grant') {
        throw new GoogleProviderError(params.grant_type === 'refresh_token' ? 'reauthentication' : 'access_denied')
      }
      throw new GoogleProviderError('unavailable')
    }
    const result: TokenBody = await response.json()
    if (typeof result.access_token !== 'string' || !result.access_token) throw new GoogleProviderError('unavailable')
    return { access_token: result.access_token, refresh_token: result.refresh_token, scope: result.scope, expiresIn: result.expires_in }
  }

  async function refreshAccess(refresh: string) {
    const cached = refreshed.get(refresh)
    if (cached && cached.expiresAt > Date.now()) return cached.token
    const grant = await token({ refresh_token: refresh, grant_type: 'refresh_token' })
    if (typeof grant.expiresIn === 'number' && Number.isFinite(grant.expiresIn) && grant.expiresIn > 30) {
      refreshed.set(refresh, { token: grant.access_token, expiresAt: Date.now() + (Math.min(grant.expiresIn, 3600) - 30) * 1000 })
    }
    return grant.access_token
  }

  function option(value: { id?: unknown; summary?: unknown; summaryOverride?: unknown; timeZone?: unknown; accessRole?: unknown }) {
    if (value.accessRole !== 'owner') return null
    const calendar = googleCalendarOption.safeParse({
      id: value.id, name: value.summaryOverride || value.summary || value.id, timeZone: value.timeZone ?? null,
    })
    return calendar.success ? calendar.data : null
  }

  async function eventRequest(access: string, calendar: string, event: string | null, method: string, body?: GoogleEvent, etag?: string) {
    const collection = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendar)}/events`
    const url = new URL(event ? `${collection}/${encodeURIComponent(event)}` : collection)
    if (method !== 'GET') url.searchParams.set('sendUpdates', 'none')
    if (method === 'POST' || method === 'PATCH') url.searchParams.set('conferenceDataVersion', '1')
    const headers = new Headers(bearer(access).headers)
    if (body) headers.set('Content-Type', 'application/json')
    if (etag) headers.set('If-Match', etag)
    const response = await send(url.href, { method, headers, body: body && JSON.stringify(body) })
    if ((response.status === 404 || response.status === 410) && (method === 'GET' || method === 'DELETE')) return null
    if (response.status === 412) throw new GoogleEventConflict()
    if (!response.ok) throw new GoogleProviderError('unavailable')
    return method === 'DELETE' ? null : await response.json() as GoogleEvent
  }

  async function getOwned(refresh: string, id: string) {
    if (!permittedCalendar(id)) return null
    const access = await refreshAccess(refresh)
    const response = await send(`${calendarApi}/${encodeURIComponent(id)}`, bearer(access))
    if (response.status === 403 || response.status === 404) return null
    if (!response.ok) throw new GoogleProviderError('unavailable')
    const body = await response.json() as (Parameters<typeof option>[0] & { primary?: boolean }) | null
    if (!body || (pin !== undefined && body.primary === true)) return null
    const selected = option(body)
    return selected?.id === id ? selected : null
  }

  async function pinnedReader(refresh:string,calendar:string,assertCurrentGrant:()=>Promise<void>){
    requirePermittedCalendar(calendar)
    if(!pin||!validGoogleCalendarPin(pin)||pin!==calendar)throw new GoogleProviderError('access_denied')
    await assertCurrentGrant()
    const verifiedCalendar=await getOwned(refresh,calendar)
    if(!verifiedCalendar)throw new DateOccurrenceError('series_not_available')
    await assertCurrentGrant()
    const access=await refreshAccess(refresh)
    return {
      scope:{pinnedSecondaryCalendarId:pin,connectionCalendarId:calendar,verifiedCalendar},
      async read(url:URL){
        await assertCurrentGrant()
        const response=await send(url.href,{method:'GET',...bearer(access)})
        if(response.status===403||response.status===404||response.status===410)return undefined
        if(!response.ok)throw new GoogleProviderError('unavailable')
        return response.json().catch(()=>null)
      },
    }
  }

  return {
    async authorizationUrl(state: string, verifier: string) {
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
      url.search = new URLSearchParams({
        client_id: settings.clientId, redirect_uri: settings.redirect, response_type: 'code',
        scope: scopes.join(' '), access_type: 'offline', prompt: 'consent select_account',
        state, code_challenge: await pkceChallenge(verifier), code_challenge_method: 'S256',
      }).toString()
      return url.href
    },

    async exchange(code: string, verifier: string) {
      const result = await token({
        code, code_verifier: verifier, redirect_uri: settings.redirect, grant_type: 'authorization_code',
      })
      const granted = new Set(typeof result.scope === 'string' ? result.scope.split(/\s+/) : [])
      if (typeof result.refresh_token !== 'string' || !result.refresh_token
        || !scopes.filter((scope) => scope.includes('/auth/calendar.')).every((scope) => granted.has(scope))) {
        throw new GoogleProviderError('access_denied')
      }
      const response = await send('https://openidconnect.googleapis.com/v1/userinfo', bearer(result.access_token))
      if (!response.ok) throw new GoogleProviderError('access_denied')
      const user: { sub?: unknown; email?: unknown; email_verified?: unknown } = await response.json()
      if (user.email_verified !== true || typeof user.email !== 'string' || typeof user.sub !== 'string'
        || !user.sub || user.sub.length > 255) throw new GoogleProviderError('access_denied')
      return { googleSubject: user.sub, email: user.email.toLowerCase(), refresh: result.refresh_token }
    },

    async list(refresh: string, after?: string) {
      if (pin !== undefined) {
        const selected = after ? null : await getOwned(refresh, pin)
        return { calendars: selected ? [selected] : [], next: null }
      }
      const access = await refreshAccess(refresh)
      const query = new URLSearchParams({ minAccessRole: 'owner', maxResults: '50' })
      if (after) query.set('pageToken', after)
      const response = await send(`${calendarApi}?${query}`, bearer(access))
      if (!response.ok) throw new GoogleProviderError('unavailable')
      const body: { items?: Parameters<typeof option>[0][]; nextPageToken?: unknown } = await response.json()
      return {
        calendars: (body.items ?? []).map(option).filter((entry) => entry !== null),
        next: typeof body.nextPageToken === 'string' && body.nextPageToken.length > 0 && body.nextPageToken.length <= 2048 ? body.nextPageToken : null,
      }
    },

    getOwned,

    async timedOccurrences(refresh: string, calendar: string, window: {
      seriesId: string; from: string; toExclusive: string
    }, assertCurrentGrant: () => Promise<void>) {
      requirePermittedCalendar(calendar)
      if (!pin || !validGoogleCalendarPin(pin)) throw new GoogleProviderError('access_denied')
      let access: string | undefined
      return readTimedGoogleOccurrences({ ...window, pinnedSecondaryCalendarId: pin, connectionCalendarId: calendar }, async url => {
        await assertCurrentGrant()
        if (access === undefined) {
          if (!await getOwned(refresh, calendar)) return undefined
          await assertCurrentGrant()
          access = await refreshAccess(refresh)
        }
        const response = await send(url.href, { method: 'GET', ...bearer(access) })
        if (response.status === 403 || response.status === 404 || response.status === 410) return undefined
        if (!response.ok) throw new GoogleProviderError('unavailable')
        return response.json().catch(() => null)
      })
    },

    async allDayOccurrences(refresh: string, calendar: string, window: {
      seriesId: string; fromDate: string; toDateExclusive: string
    }, assertCurrentGrant: () => Promise<void>) {
      const owned=await pinnedReader(refresh,calendar,assertCurrentGrant)
      return readAllDayGoogleOccurrences({...window,...owned.scope},owned.read)
    },

    async recurringSeries(refresh: string, calendar: string, window: {
      fromDate: string; toDateExclusive: string
    }, assertCurrentGrant: () => Promise<void>){
      const owned=await pinnedReader(refresh,calendar,assertCurrentGrant)
      return discoverGoogleSeries({...window,...owned.scope},owned.read)
    },

    async events(refresh: string, calendar: string) {
      requirePermittedCalendar(calendar)
      const access = await refreshAccess(refresh)
      return {
        get: (id: string) => eventRequest(access, calendar, id, 'GET'),
        insert: (body: GoogleEvent) => eventRequest(access, calendar, null, 'POST', body),
        patch: (id: string, body: GoogleEvent, etag: string) => eventRequest(access, calendar, id, 'PATCH', body, etag),
        remove: (id: string, etag: string) => eventRequest(access, calendar, id, 'DELETE', undefined, etag),
      }
    },

    async changes(refresh: string, calendar: string, cursor: { sync_token: string | null; page_token: string | null }) {
      requirePermittedCalendar(calendar)
      const access = await refreshAccess(refresh)
      const url = new URL(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendar)}/events`)
      // Keep the field mask stable across full sync and delta pulls; opt-in only controls the app response.
      const timingFields = pin === calendar ? 'dateTime,date' : 'dateTime'
      url.search = new URLSearchParams({
        maxResults: '40', showDeleted: 'true', singleEvents: 'false',
        fields: 'items(id,etag,updated,status,visibility,eventType,summary,start('+timingFields+'),end('+timingFields+'),recurrence,recurringEventId,extendedProperties(private(aynLink,aynFingerprint))),nextPageToken,nextSyncToken',
      }).toString()
      if (cursor.sync_token) url.searchParams.set('syncToken', cursor.sync_token)
      if (cursor.page_token) url.searchParams.set('pageToken', cursor.page_token)
      const response = await send(url.href, bearer(access))
      if (response.status === 410 && (cursor.sync_token || cursor.page_token)) throw new GoogleSyncCursorExpired()
      if (!response.ok) throw new GoogleProviderError('unavailable')
      const payload: unknown = await response.json().catch(() => null)
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new GoogleProviderError('unavailable')
      const page = payload as { items?: unknown; nextPageToken?: unknown; nextSyncToken?: unknown }
      if ((page.items !== undefined && !Array.isArray(page.items)) || (Array.isArray(page.items) && page.items.length > 40)) {
        throw new GoogleProviderError('unavailable')
      }
      const validToken = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 4096
      // A malformed explicit cursor is not an omitted cursor. Never finalize an
      // ambiguous page: that could advance the sync token past unread changes.
      if ((page.nextPageToken !== undefined && !validToken(page.nextPageToken))
        || (page.nextSyncToken !== undefined && !validToken(page.nextSyncToken))) {
        throw new GoogleProviderError('unavailable')
      }
      const nextPage = validToken(page.nextPageToken) ? page.nextPageToken : null
      const nextSync = validToken(page.nextSyncToken) ? page.nextSyncToken : null
      if ((nextPage === null) === (nextSync === null)
        || nextPage && nextPage === cursor.page_token) throw new GoogleProviderError('unavailable')
      const items = (page.items ?? []) as GoogleEventChange[]
      if (items.some((item) => !item || !googleCalendarId.safeParse(item.id).success)) throw new GoogleProviderError('unavailable')
      return { items, nextPage, nextSync }
    },

    async revoke(refresh: string) {
      const response = await send('https://oauth2.googleapis.com/revoke', form({ token: refresh }))
      if (response.ok) return
      const data = response.status === 400 ? await response.json().catch(() => null) as { error?: unknown } | null : null
      if (data?.error !== 'invalid_token') throw new GoogleProviderError('unavailable')
    },
  }
}

export class GoogleEventConflict extends Error {}

export interface GoogleEvent {
  visibility?: string
  eventType?: string
  recurrence?: string[]
  recurringEventId?: string
  id?: string
  etag?: string
  summary?: string
  start?: { dateTime?: string; date?: string }
  end?: { dateTime?: string; date?: string }
  status?: string
  attendees?: unknown[]
  attendeesOmitted?: boolean
  hangoutLink?: string
  extendedProperties?: { private?: Record<string, string> }
  conferenceData?: {
    createRequest?: {
      requestId?: string
      conferenceSolutionKey?: { type: 'hangoutsMeet' }
      status?: { statusCode?: string }
    }
    entryPoints?: { entryPointType?: string; uri?: string }[]
  }
}

export interface GoogleEventChange extends GoogleEvent {
  updated?: string
}
