import { base64url } from 'jose'
import { scopes } from '../../apps/api/src/google/client'
import type { GoogleEvent } from '../../apps/api/src/google/client'
import { pkceChallenge } from '../../apps/api/src/google/crypto'
import { startAgendaHarness } from './agenda'
import { testEmail } from './access'

export const ownedCalendar = { id: 'owned@example.invalid', name: 'Kalender Sintetis', timeZone: 'Asia/Jakarta' }
export const sharedCalendar = { id: 'shared@example.invalid', name: 'Kalender Tim Lain', timeZone: null }
const calendarResponse = (calendar: typeof ownedCalendar | typeof sharedCalendar, accessRole: 'owner' | 'writer') => ({
  id: calendar.id, summary: calendar.name, timeZone: calendar.timeZone, accessRole,
})

export function googleFixture(origin: string, user = 'assistant', email = testEmail(user), calendar = ownedCalendar) {
  const challenges = new Map<string, string>()
  const completed: string[] = []
  const revoked: string[] = []
  const events = new Map<string, GoogleEvent>()
  const eventWrites: { method: string; event: GoogleEvent; ifMatch: string | null }[] = []
  const changes = new Map<string, Response>()
  const changeCalls: URLSearchParams[] = []
  let refreshCalls = 0
  let offlineEvents = false
  let revision = 0
  let outage = false
  let expiredRefresh = false

  const provider: typeof fetch = async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    if (url.href === 'https://oauth2.googleapis.com/token') {
      const form = new URLSearchParams(await request.text())
      if (form.get('client_id') !== 'client-synthetic' || form.get('client_secret') !== 'secret-synthetic') {
        return Response.json({ error: 'invalid_client' }, { status: 400 })
      }
      if (form.get('grant_type') === 'refresh_token') {
        refreshCalls += 1
        if (expiredRefresh) return Response.json({ error: 'invalid_grant' }, { status: 400 })
        if (!form.get('refresh_token')?.startsWith('synthetic-refresh-')) return new Response(null, { status: 403 })
        return Response.json({ access_token: 'refreshed', expires_in: 3600 })
      }
      const code = form.get('code') ?? ''
      if (form.get('grant_type') !== 'authorization_code' || form.get('redirect_uri') !== origin + '/'
        || !challenges.has(code) || challenges.get(code) !== await pkceChallenge(form.get('code_verifier') ?? '')) {
        return Response.json({ error: 'invalid_grant' }, { status: 400 })
      }
      completed.push(code)
      return Response.json({
        access_token: `exchanged-${code}`,
        refresh_token: `synthetic-refresh-${code}`,
        scope: (code === 'limited' ? scopes.slice(0, 3) : scopes).join(' '),
      })
    }
    if (url.href === 'https://openidconnect.googleapis.com/v1/userinfo') {
      const code = request.headers.get('Authorization')?.slice('Bearer exchanged-'.length)
      const subject = code === 'mismatch' ? 'other-owner' : user
      return Response.json({ sub: `google-${subject}`, email: code === 'mismatch' ? testEmail(subject) : email, email_verified: code !== 'unverified' })
    }
    if (url.origin === 'https://www.googleapis.com' && url.pathname.startsWith('/calendar/v3/users/me/calendarList')
      && request.headers.get('Authorization') === 'Bearer refreshed') {
      const id = decodeURIComponent(url.pathname.split('/').at(-1) ?? '')
      if (id === calendar.id) return Response.json(calendarResponse(calendar, 'owner'))
      if (id === sharedCalendar.id) return Response.json(calendarResponse(sharedCalendar, 'writer'))
      if (id !== 'calendarList' || url.searchParams.get('minAccessRole') !== 'owner') return new Response(null, { status: 404 })
      if (url.searchParams.get('pageToken') === 'page-two') return Response.json({ items: [] })
      return Response.json({
        items: [calendarResponse(calendar, 'owner'), calendarResponse(sharedCalendar, 'writer')],
        nextPageToken: 'page-two',
      })
    }
    if (url.origin === 'https://www.googleapis.com' && url.pathname.startsWith('/calendar/v3/calendars/')
      && request.headers.get('Authorization') === 'Bearer refreshed') {
      if (offlineEvents) return new Response(null, { status: 503 })
      const [, calendarPath, resource, eventId] = url.pathname.split('/').slice(3)
      if (decodeURIComponent(calendarPath ?? '') !== calendar.id || resource !== 'events') {
        return new Response(null, { status: 404 })
      }
      if (request.method === 'GET' && !eventId) {
        changeCalls.push(url.searchParams)
        const key = JSON.stringify([url.searchParams.get('syncToken'), url.searchParams.get('pageToken')])
        return changes.get(key)?.clone() ?? Response.json({ items: [], nextSyncToken: 'empty-pass' })
      }
      const before = eventId ? events.get(eventId) : undefined
      if (request.method === 'GET') return before ? Response.json(before) : new Response(null, { status: 404 })
      const ifMatch = request.headers.get('If-Match')
      if (url.searchParams.get('sendUpdates') !== 'none') throw new Error('Unexpected attendee notifications')
      if (request.method === 'DELETE') {
        if (!before) return new Response(null, { status: 404 })
        if (ifMatch !== before.etag) return new Response(null, { status: 412 })
        eventWrites.push({ method: request.method, event: before, ifMatch })
        events.delete(eventId!)
        return new Response(null, { status: 204 })
      }
      if (url.searchParams.get('conferenceDataVersion') !== '1') throw new Error('Expected conference data version')
      const body = await request.json() as GoogleEvent
      eventWrites.push({ method: request.method, event: body, ifMatch })
      const id = eventId ?? body.id
      if (!id) return new Response(null, { status: 400 })
      if (request.method === 'POST' && events.has(id)) return new Response(null, { status: 409 })
      if (request.method === 'PATCH' && !before) return new Response(null, { status: 404 })
      if (request.method === 'PATCH' && ifMatch !== before?.etag) return new Response(null, { status: 412 })
      const event = { ...before, ...body, id, etag: `"synthetic-${++revision}"` }
      if (body.conferenceData?.createRequest) {
        event.conferenceData = { createRequest: { ...body.conferenceData.createRequest, status: { statusCode: 'pending' } } }
      }
      events.set(id, event)
      return Response.json(event)
    }
    if (url.href === 'https://oauth2.googleapis.com/revoke') {
      if (outage) return new Response(null, { status: 503 })
      const token = new URLSearchParams(await request.text()).get('token')
      if (!token?.startsWith('synthetic-refresh-')) return new Response(null, { status: 400 })
      revoked.push(token)
      return new Response(null, { status: 200 })
    }
    throw new Error(`Unexpected Google request: ${url.origin}${url.pathname}`)
  }

  const bindings = {
    GOOGLE_CLIENT_ID: 'client-synthetic', GOOGLE_CLIENT_SECRET: 'secret-synthetic',
    GOOGLE_TOKEN_KEY: base64url.encode(new Uint8Array(32).fill(7)), GOOGLE_REDIRECT_URI: origin + '/',
  }

  function consent(code: string, location: string) {
    const url = new URL(location)
    if (url.origin !== 'https://accounts.google.com' || url.searchParams.get('code_challenge_method') !== 'S256') {
      throw new Error('Expected Google authorization with PKCE')
    }
    challenges.set(code, url.searchParams.get('code_challenge') ?? '')
    return { state: url.searchParams.get('state'), code }
  }

  return {
    origin,
    bindings,
    consent,
    completed,
    revoked,
    provider,
    events,
    eventWrites,
    changeCalls,
    refreshCount: () => refreshCalls,
    changePage(sync: string | null, page: string | null, response: Response) {
      changes.set(JSON.stringify([sync, page]), response)
    },
    eventsOffline: (value: boolean) => { offlineEvents = value },
    updateEvent(id: string, patch: Partial<GoogleEvent>) {
      const event = events.get(id)
      if (!event) throw new Error('Event unavailable')
      events.set(id, { ...event, ...patch, etag: `"synthetic-${++revision}"` })
    },
    outage: (value: boolean) => { outage = value },
    expireRefresh: () => { expiredRefresh = true },
  }
}

export async function startGoogleHarness(origin = 'https://ayn-office.example.invalid') {
  const google = googleFixture(origin)
  const harness = await startAgendaHarness(google.provider)
  return {...harness,...google,bindings:{...harness.bindings,...google.bindings}}
}
