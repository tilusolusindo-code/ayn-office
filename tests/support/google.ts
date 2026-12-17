import { base64url } from 'jose'
import { scopes } from '../../apps/api/src/google/client'
import { pkceChallenge } from '../../apps/api/src/google/crypto'
import { startAgendaHarness } from './agenda'
import { testEmail } from './access'

export const ownedCalendar = { id: 'owned@example.invalid', name: 'Kalender Sintetis', timeZone: 'Asia/Jakarta' }
export const sharedCalendar = { id: 'shared@example.invalid', name: 'Kalender Tim Lain', timeZone: null }
const calendarResponse = (calendar: typeof ownedCalendar | typeof sharedCalendar, accessRole: 'owner' | 'writer') => ({
  id: calendar.id, summary: calendar.name, timeZone: calendar.timeZone, accessRole,
})

export async function startGoogleHarness(origin = 'https://ayn-office.example.invalid') {
  const challenges = new Map<string, string>()
  const completed: string[] = []
  const revoked: string[] = []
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
        if (expiredRefresh) return Response.json({ error: 'invalid_grant' }, { status: 400 })
        if (!form.get('refresh_token')?.startsWith('synthetic-refresh-')) return new Response(null, { status: 403 })
        return Response.json({ access_token: 'refreshed' })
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
      const subject = code === 'mismatch' ? 'other-owner' : 'assistant'
      return Response.json({ sub: `google-${subject}`, email: testEmail(subject), email_verified: code !== 'unverified' })
    }
    if (url.origin === 'https://www.googleapis.com' && url.pathname.startsWith('/calendar/v3/users/me/calendarList')
      && request.headers.get('Authorization') === 'Bearer refreshed') {
      const id = decodeURIComponent(url.pathname.split('/').at(-1) ?? '')
      if (id === ownedCalendar.id) return Response.json(calendarResponse(ownedCalendar, 'owner'))
      if (id === sharedCalendar.id) return Response.json(calendarResponse(sharedCalendar, 'writer'))
      if (id !== 'calendarList' || url.searchParams.get('minAccessRole') !== 'owner') return new Response(null, { status: 404 })
      if (url.searchParams.get('pageToken') === 'page-two') return Response.json({ items: [] })
      return Response.json({
        items: [calendarResponse(ownedCalendar, 'owner'), calendarResponse(sharedCalendar, 'writer')],
        nextPageToken: 'page-two',
      })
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

  const harness = await startAgendaHarness(provider)
  const bindings = {
    ...harness.bindings,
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
    ...harness,
    origin,
    bindings,
    consent,
    completed,
    revoked,
    outage: (value: boolean) => { outage = value },
    expireRefresh: () => { expiredRefresh = true },
  }
}
