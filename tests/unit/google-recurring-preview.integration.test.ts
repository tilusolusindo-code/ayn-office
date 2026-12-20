import { expect, it, vi } from 'vitest'
import { googleCalendarPath } from '../../packages/contracts/src/google-calendar'
import { googleTokenVault } from '../../apps/api/src/google/crypto'
import { googleRoutes } from '../../apps/api/src/google/routes'
import { hashToken } from '../../apps/api/src/access/repository'
import { startAgendaHarness } from '../support/agenda'

const origin = 'https://ayn-office.example.invalid'
const pin = 'calendar-uat@group.calendar.google.com'
const events = '/calendar/v3/calendars/' + encodeURIComponent(pin) + '/events/'
const body = { seriesId: 'fixture-series', from: '2090-01-01T00:00:00+07:00', toExclusive: '2090-01-04T00:00:00+07:00' }
const date = (dateTime: string) => ({ dateTime })
const parent = {
  id: body.seriesId, status: 'confirmed', recurrence: ['RRULE:FREQ=DAILY'],
  start: date('2090-01-01T09:00:00+07:00'), end: date('2090-01-01T10:00:00+07:00'),
}
const confirmed = {
  id: 'provider-occurrence', recurringEventId: parent.id, status: 'confirmed', summary: 'Agenda sintetis', etag: '"provider-etag"',
  originalStartTime: date('2090-01-01T09:00:00+07:00'),
  start: date('2090-01-02T09:00:00+07:00'), end: date('2090-01-02T10:00:00+07:00'),
}
const cancelled = {
  id: 'provider-cancelled', recurringEventId: parent.id, status: 'cancelled',
  originalStartTime: date('2090-01-02T09:00:00+07:00'), summary: 'cancelled payload hidden',
}

it('guards the D1/Hono recurring preview by origin, identity, active session, exact grant, and current generation', async () => {
  const calls: { path: string; method: string; redirect: RequestRedirect | undefined }[] = []
  let changeGrant: (() => Promise<unknown>) | undefined
  const transport = vi.fn<typeof fetch>(async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    calls.push({ path: url.pathname, method: request.method, redirect: init?.redirect })
    if (url.href === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'mock-token', expires_in: 3600 })
    if (url.origin !== 'https://www.googleapis.com') return new Response(null, { status: 503 })
    if (url.pathname === '/calendar/v3/users/me/calendarList/' + encodeURIComponent(pin)) {
      return Response.json({ id: pin, summary: 'AYN UAT synthetic', timeZone: 'Asia/Jakarta', accessRole: 'owner' })
    }
    if (url.pathname === events + parent.id) return Response.json(parent)
    if (url.pathname === events + parent.id + '/instances') {
      await changeGrant?.()
      return Response.json({ items: [cancelled, confirmed] })
    }
    return new Response(null, { status: 404 })
  })
  const h = await startAgendaHarness(transport)
  try {
    const tokenKey = 'A'.repeat(43)
    const bindings = { ...h.bindings, GOOGLE_CLIENT_ID: 'fixture-client', GOOGLE_CLIENT_SECRET: 'fixture-secret',
      GOOGLE_REDIRECT_URI: origin + '/', GOOGLE_TOKEN_KEY: tokenKey, GOOGLE_ALLOWED_CALENDAR_ID: pin }
    const sealed = await (await googleTokenVault(tokenKey)).seal('fixture-refresh', ['google-refresh', 'assistant', 'office'])
    await h.database.prepare(`INSERT INTO google_calendar_connections(
      subject,workspace_id,google_subject,google_email,refresh_sealed,calendar_id,calendar_name,created_at
    ) VALUES('assistant','office','fixture-google-subject','assistant@example.invalid', ?, ?, 'Synthetic',unixepoch())`).bind(sealed, pin).run()
    const assistant = await h.credentials('assistant')
    const other = await h.credentials('other-owner')
    const treasurer = await h.credentials('treasurer')
    const path = (workspace: string) => googleCalendarPath(workspace) + '/changes/recurring-preview'
    const verifiedSubjects = new Map([[assistant.jwt, 'assistant'], [other.jwt, 'other-owner'], [treasurer.jwt, 'treasurer']])
    const routes = googleRoutes(async jwt => {
      const subject = jwt && verifiedSubjects.get(jwt)
      return subject ? { subject, email: subject + '@example.invalid', expiresAt: 4_000_000_000 } : undefined
    }, transport, undefined, { timedRecurrencePreview: true })
    const post = (data: unknown = body, {
      actor = assistant, workspace = 'office', requestOrigin = origin, cookie = true, env = bindings,
    } = {}, app: Pick<typeof routes, 'request'> = routes) => app.request(origin + path(workspace), {
      method: 'POST', headers: {
        'Content-Type': 'application/json', Origin: requestOrigin, 'Cf-Access-Jwt-Assertion': actor.jwt,
        ...(cookie ? { Cookie: '__Host-ayn_session=' + actor.token } : {}),
      }, body: JSON.stringify(data),
    }, env)
    expect((await post(body, {}, h.app)).status).toBe(404)
    expect((await post(body, { requestOrigin: 'https://elsewhere.example.invalid' })).status).toBe(403)
    expect((await post(body, { cookie: false })).status).toBe(401)
    expect((await post(body, { actor: { token: assistant.token, jwt: other.jwt } })).status).toBe(404)
    expect((await post(body, { actor: other })).status).toBe(404)
    expect((await post(body, { actor: treasurer })).status).toBe(404)
    expect((await post(body, { workspace: 'other' })).status).toBe(404)
    expect((await post(body, { env: { ...bindings, GOOGLE_ALLOWED_CALENDAR_ID: 'another@group.calendar.google.com' } })).status).toBe(404)
    expect((await post({ ...body, calendarId: 'primary' })).status).toBe(400)
    expect((await post({ ...body, toExclusive: '2090-06-01T00:00:00Z' })).status).toBe(400)
    expect(calls).toEqual([])

    const response = await post()
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    const output = await response.json()
    expect(output).toEqual({ complete: true, occurrences: [{
      id: expect.stringMatching(/^[a-f0-9]{64}$/u), status: 'confirmed',
      originalStartAt: '2090-01-01T02:00:00.000Z', title: 'Agenda sintetis',
      startsAt: '2090-01-02T02:00:00.000Z', endsAt: '2090-01-02T03:00:00.000Z',
    }, {
      id: expect.stringMatching(/^[a-f0-9]{64}$/u), status: 'cancelled', originalStartAt: '2090-01-02T02:00:00.000Z',
    }] })
    expect(await (await post()).json()).toEqual(output)
    expect(calls.slice(0, 4)).toEqual([
      { method: 'POST', path: '/token', redirect: 'manual' },
      { method: 'GET', path: '/calendar/v3/users/me/calendarList/' + encodeURIComponent(pin), redirect: 'manual' },
      { method: 'GET', path: events + parent.id, redirect: 'manual' },
      { method: 'GET', path: events + parent.id + '/instances', redirect: 'manual' },
    ])
    expect(calls.every(({ method, path }) => method === 'GET' || path === '/token')).toBe(true)

    // Revoke the already authenticated session mid-flight: the route should disclose no stale provider data.
    const hash = await hashToken(assistant.token)
    changeGrant = () => h.database.prepare('UPDATE sessions SET revoked_at=unixepoch() WHERE id_hash=?').bind(hash).run()
    const revoked = await post()
    expect(revoked.status).toBe(404)
    expect(await revoked.json()).toEqual({ error: { code: 'not_found' } })
    const before = calls.length
    expect((await post()).status).toBe(404)
    expect(calls.length).toBe(before)
  } finally {
    await h.runtime.dispose()
  }
}, 35_000)
