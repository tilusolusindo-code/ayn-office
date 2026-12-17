import { googleCalendarOption } from '@ayn/contracts'
import type { WorkerBindings } from '../env'
import { pkceChallenge } from './crypto'

export const scopes = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events.owned',
] as const

export function googleSettings(bindings: WorkerBindings, origin: string) {
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: secret,
    GOOGLE_REDIRECT_URI: redirect, GOOGLE_TOKEN_KEY: tokenKey } = bindings
  if (!clientId || !secret || !redirect || !tokenKey || !/^[A-Za-z0-9_-]{43}$/.test(tokenKey)) return
  const expected = new URL('/', origin)
  if (redirect !== expected.href) return
  if (expected.protocol !== 'https:'
    && !(bindings.APP_MODE === 'development'
      && expected.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(expected.hostname))) return
  return { clientId, secret, redirect, tokenKey }
}

export type GoogleSettings = NonNullable<ReturnType<typeof googleSettings>>
const calendarApi = 'https://www.googleapis.com/calendar/v3/users/me/calendarList'
const tokenEndpoint = 'https://oauth2.googleapis.com/token'

interface TokenBody {
  access_token?: string
  refresh_token?: string
  scope?: string
}

export class GoogleProviderError extends Error {
  constructor(readonly reason: 'reauthentication' | 'access_denied' | 'unavailable') {
    super('Google provider request failed')
  }
}

export function googleClient(settings: GoogleSettings, request: typeof fetch) {
  function send(url: string, init: RequestInit = {}) {
    return request(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(7_000) })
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
    return { access_token: result.access_token, refresh_token: result.refresh_token, scope: result.scope }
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
      const { access_token: access } = await token({ refresh_token: refresh, grant_type: 'refresh_token' })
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

    async getOwned(refresh: string, id: string) {
      const { access_token: access } = await token({ refresh_token: refresh, grant_type: 'refresh_token' })
      const response = await send(`${calendarApi}/${encodeURIComponent(id)}`, bearer(access))
      if (response.status === 403 || response.status === 404) return null
      if (!response.ok) throw new GoogleProviderError('unavailable')
      const selected = option(await response.json())
      return selected?.id === id ? selected : null
    },

    async events(refresh: string, calendar: string) {
      const { access_token: access } = await token({ refresh_token: refresh, grant_type: 'refresh_token' })
      return {
        get: (id: string) => eventRequest(access, calendar, id, 'GET'),
        insert: (body: GoogleEvent) => eventRequest(access, calendar, null, 'POST', body),
        patch: (id: string, body: GoogleEvent, etag: string) => eventRequest(access, calendar, id, 'PATCH', body, etag),
        remove: (id: string, etag: string) => eventRequest(access, calendar, id, 'DELETE', undefined, etag),
      }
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
  id?: string
  etag?: string
  summary?: string
  start?: { dateTime?: string }
  end?: { dateTime?: string }
  status?: string
  attendees?: unknown[]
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
