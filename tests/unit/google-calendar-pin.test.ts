import { expect, it, vi } from 'vitest'
import { googleClient, googleSettings, scopes } from '../../apps/api/src/google/client'
import { validGoogleCalendarPin } from '../../apps/api/src/google/calendar-pin'
import { POSTGRES_STAGING_ORIGIN } from '../../apps/api/src/postgres-staging-origin'

const calendarId = 'ayn-uat-2026@group.calendar.google.com'
const otherId = 'another-calendar@group.calendar.google.com'
const env = {
  ENABLE_POSTGRES_STAGING_GOOGLE: 'true',
  GOOGLE_CLIENT_ID: 'synthetic-client',
  GOOGLE_CLIENT_SECRET: 'synthetic-secret',
  GOOGLE_TOKEN_KEY: 'a'.repeat(43),
  GOOGLE_REDIRECT_URI: POSTGRES_STAGING_ORIGIN + '/',
}
const encoded = encodeURIComponent(calendarId)
const meta = '/calendar/v3/users/me/calendarList/' + encoded
const eventsPath = '/calendar/v3/calendars/' + encoded + '/events'
const listed = { id: calendarId, summary: 'AYN OFFICE UAT', timeZone: 'Asia/Jakarta', accessRole: 'owner' }

function setup(calendarBody = listed) {
  const settings = googleSettings({ ...env, GOOGLE_ALLOWED_CALENDAR_ID: calendarId }, POSTGRES_STAGING_ORIGIN)
  if (!settings) throw new Error('Synthetic Google settings unavailable')
  const calls: { path: string; method: string; url: URL }[] = []
  const request = vi.fn<typeof fetch>(async (input, init) => {
    const req = new Request(input, init)
    const url = new URL(req.url)
    calls.push({ path: url.pathname, method: req.method, url })
    if (url.href === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'mock', expires_in: 3600 })
    if (url.origin !== 'https://www.googleapis.com') return new Response(null, { status: 503 })
    if (url.pathname === meta) return Response.json(calendarBody)
    if (url.pathname === eventsPath && url.searchParams.has('showDeleted')) return Response.json({ items: [], nextSyncToken: 'fixture-sync' })
    if (url.pathname.startsWith(eventsPath) && req.method === 'DELETE') return new Response(null, { status: 204 })
    if (url.pathname === eventsPath || url.pathname === eventsPath + '/fixture-event') return Response.json({ id: 'fixture-event' })
    return new Response(null, { status: 503 })
  })
  return { client: googleClient(settings, request), request, calls }
}

it('requires an exact dedicated secondary calendar ID on staging, but keeps unrelated runtime settings unchanged', () => {
  expect(googleSettings(env, POSTGRES_STAGING_ORIGIN)).toBeUndefined()
  expect(googleSettings({ ...env, ENABLE_POSTGRES_STAGING_GOOGLE: 'false', GOOGLE_ALLOWED_CALENDAR_ID: calendarId }, POSTGRES_STAGING_ORIGIN)).toBeUndefined()
  for (const id of ['primary', 'owner@example.invalid', calendarId + '\n', ' ' + calendarId, calendarId.toUpperCase(), 'room%42@group.calendar.google.com', 'x/y@group.calendar.google.com', '']) {
    expect(validGoogleCalendarPin(id)).toBe(false)
    expect(googleSettings({ ...env, GOOGLE_ALLOWED_CALENDAR_ID: id }, POSTGRES_STAGING_ORIGIN)).toBeUndefined()
  }
  const origin = 'https://synthetic.example.invalid'
  const alternative = { ...env, ENABLE_POSTGRES_STAGING_GOOGLE: undefined, GOOGLE_REDIRECT_URI: origin + '/' }
  expect(googleSettings(alternative, origin)).toBeDefined()
  expect(googleSettings({ ...alternative, ENABLE_POSTGRES_STAGING_GOOGLE: 'true' }, origin)).toBeUndefined()
  expect(googleSettings({ ...env, GOOGLE_ALLOWED_CALENDAR_ID: calendarId }, POSTGRES_STAGING_ORIGIN)?.allowedCalendarId).toBe(calendarId)
})

it('discovers exactly the pinned owner calendar without listing metadata for any other calendar', async () => {
  const { client, calls } = setup()
  await expect(client.list('synthetic-refresh')).resolves.toEqual({
    calendars: [{ id: calendarId, name: 'AYN OFFICE UAT', timeZone: 'Asia/Jakarta' }], next: null,
  })
  expect(calls.map(({ path }) => path)).toEqual(['/token', meta])
  await expect(client.list('synthetic-refresh', 'stale-cursor')).resolves.toEqual({ calendars: [], next: null })
  expect(calls).toHaveLength(2)
  for (const body of [{ ...listed, accessRole: 'writer' }, { ...listed, primary: true }, { ...listed, id: otherId }]) {
    await expect(setup(body).client.list('synthetic-refresh')).resolves.toEqual({ calendars: [], next: null })
  }
})

it('rejects wrong selection, import and every outbound operation before a token refresh or provider request', async () => {
  const { client, request } = setup()
  for (const id of [otherId, 'primary', calendarId + ' ', encoded, calendarId.toUpperCase()]) {
    await expect(client.getOwned('synthetic-refresh', id)).resolves.toBeNull()
    await expect(client.changes('synthetic-refresh', id, { sync_token: null, page_token: null })).rejects.toMatchObject({ reason: 'access_denied' })
    await expect(client.events('synthetic-refresh', id)).rejects.toMatchObject({ reason: 'access_denied' })
  }
  expect(request).not.toHaveBeenCalled()
})

it('limits inbound and outbound mutations including cancellation to the same exact group calendar and preserves OAuth scopes', async () => {
  const { client, calls } = setup()
  const auth = new URL(await client.authorizationUrl('state', 'synthetic-pkce-verifier'))
  expect(auth.searchParams.get('scope')?.split(' ')).toEqual([...scopes])
  const agenda = await client.events('synthetic-refresh', calendarId)
  await agenda.get('fixture-event')
  await agenda.insert({ id: 'fixture-event' })
  await agenda.patch('fixture-event', { summary: 'Synthetic only' }, 'fixture-etag')
  await agenda.remove('fixture-event', 'fixture-etag')
  await expect(client.changes('synthetic-refresh', calendarId, { sync_token: null, page_token: null })).resolves.toMatchObject({ nextSync: 'fixture-sync' })
  expect(calls.map(({ path, method }) => [path, method])).toEqual([
    ['/token', 'POST'],
    [eventsPath + '/fixture-event', 'GET'],
    [eventsPath, 'POST'],
    [eventsPath + '/fixture-event', 'PATCH'],
    [eventsPath + '/fixture-event', 'DELETE'],
    [eventsPath, 'GET'],
  ])
  expect(calls[4]?.url.searchParams.get('sendUpdates')).toBe('none')
})
