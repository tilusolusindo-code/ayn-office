import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { GOOGLE_COMPLETE_PATH, googleCalendarList, googleCalendarPath, googleCalendarStatus } from '../../packages/contracts/src/index'
import { pkceChallenge, googleTokenVault } from '../../apps/api/src/google/crypto'
import { hashToken } from '../../apps/api/src/access/repository'
import { scopes } from '../../apps/api/src/google/client'
import { ownedCalendar, sharedCalendar, startGoogleHarness } from '../support/google'

const path = googleCalendarPath('office')
let harness: Awaited<ReturnType<typeof startGoogleHarness>>
let assistant: Awaited<ReturnType<typeof harness.credentials>>

beforeAll(async () => {
  harness = await startGoogleHarness()
  assistant = await harness.credentials('assistant')
}, 15_000)
afterAll(async () => { await harness?.runtime.dispose() })

function request(
  pathname: string,
  options: { method?: string; body?: unknown; credentials?: typeof assistant; origin?: string } = {},
) {
  const credentials = options.credentials ?? assistant
  const headers = new Headers({
    Origin: options.origin ?? harness.origin,
    'Cf-Access-Jwt-Assertion': credentials.jwt,
    Cookie: `__Host-ayn_session=${credentials.token}`,
  })
  if (options.body !== undefined) headers.set('Content-Type', 'application/json')
  return harness.app.request(harness.origin + pathname, {
    method: options.method, headers, body: JSON.stringify(options.body),
  }, harness.bindings)
}

async function begin(code: string) {
  const response = await request(path + '/start', { method: 'POST' })
  expect(response.status).toBe(200)
  const { url } = await response.json() as { url: string }
  return { ...harness.consent(code, url), url: new URL(url) }
}

describe('Google Calendar OAuth dan pengelolaan koneksi', () => {
  it('menolak akses di luar mandat, origin asing, dan fitur yang tidak dikonfigurasi', async () => {
    const denied = await harness.credentials('treasurer')
    expect((await request(path, { credentials: denied })).status).toBe(404)
    expect((await request(googleCalendarPath('other'))).status).toBe(404)
    expect((await request(path + '/start', { method: 'POST', origin: 'https://example.invalid' })).status).toBe(403)
    expect((await request(path + '/start', { method: 'POST', credentials: denied })).status).toBe(404)
    expect((await harness.app.request(harness.origin + path, undefined, harness.bindings)).status).toBe(401)
    const response = await harness.app.request(harness.origin + path, {
      headers: { 'Cf-Access-Jwt-Assertion': assistant.jwt, Cookie: `__Host-ayn_session=${assistant.token}` },
    }, { ...harness.bindings, GOOGLE_REDIRECT_URI: 'https://unrelated.example.invalid/' })
    expect(googleCalendarStatus.parse(await response.json())).toEqual({ status: 'unavailable' })
    expect(harness.completed).toEqual([])
  })

  it('mengikat PKCE ke sesi, origin terdaftar, state sekali pakai dan masa berlaku', async () => {
    const expired = await begin('expired')
    await harness.database.prepare('UPDATE google_oauth_states SET expires_at = unixepoch() - 1').run()
    expect((await request(GOOGLE_COMPLETE_PATH, { method: 'POST', body: { code: expired.code, state: expired.state } })).status).toBe(400)

    const { state, code, url } = await begin('main')
    expect(url.searchParams.get('scope')?.split(' ')).toEqual(scopes)
    expect(url.searchParams.get('access_type')).toBe('offline')
    expect(url.searchParams.get('redirect_uri')).toBe(harness.origin + '/')
    const pending = await harness.database.prepare('SELECT state_hash, verifier_sealed FROM google_oauth_states')
      .first<{ state_hash: string; verifier_sealed: string }>()
    const hash = await hashToken(state!)
    expect(pending?.state_hash).toBe(hash)
    const vault = await googleTokenVault(harness.bindings.GOOGLE_TOKEN_KEY)
    const verifier = await vault.open(pending!.verifier_sealed, ['google-pkce', 'assistant', await hashToken(assistant.token), hash])
    expect(await pkceChallenge(verifier)).toBe(url.searchParams.get('code_challenge'))
    expect(pending?.verifier_sealed).not.toContain(verifier)

    const body = { code, state }
    expect((await request(GOOGLE_COMPLETE_PATH, { method: 'POST', body, credentials: await harness.credentials('assistant') })).status).toBe(400)
    const responses = await Promise.all([
      request(GOOGLE_COMPLETE_PATH, { method: 'POST', body }),
      request(GOOGLE_COMPLETE_PATH, { method: 'POST', body }),
    ])
    expect(responses.map((response) => response.status).sort()).toEqual([200, 400])
    expect(harness.completed).toEqual(['main'])
    const persisted = await harness.database.prepare('SELECT refresh_sealed FROM google_calendar_connections').first<string>('refresh_sealed')
    expect(persisted).not.toContain('synthetic-refresh-main')
    expect(await vault.open(persisted!, ['google-refresh', 'assistant', 'office'])).toBe('synthetic-refresh-main')
    await expect(vault.open(persisted!, ['google-refresh', 'assistant', 'other'])).rejects.toThrow()
  })

  it('memilih kalender milik akun serta membatasi koneksi dan pencabutan ke ruang kerja yang tepat', async () => {
    await harness.database.prepare(`
      INSERT INTO mandates(id, subject, workspace_id, role, parent_id, starts_at, expires_at)
      VALUES ('second-workspace', 'assistant', 'other', 'assistant', 'other-office-root', unixepoch(), unixepoch() + 3500)
    `).run()
    const another = googleCalendarPath('other')
    expect(googleCalendarStatus.parse(await (await request(another)).json())).toEqual({ status: 'connected_elsewhere' })
    expect((await request(another + '/start', { method: 'POST' })).status).toBe(409)
    expect((await request(another + '/calendars')).status).toBe(404)
    expect((await request(another, { method: 'DELETE' })).status).toBe(404)
    const page = await request(path + '/calendars')
    expect(googleCalendarList.parse(await page.json())).toEqual({ calendars: [ownedCalendar], next: 'page-two' })
    expect(googleCalendarList.parse(await (await request(path + '/calendars?after=page-two')).json()))
      .toEqual({ calendars: [], next: null })
    expect((await request(path + '/calendar', { method: 'PUT', body: { id: sharedCalendar.id } })).status).toBe(404)
    expect((await request(path + '/calendar', { method: 'PUT', body: { id: '..' } })).status).toBe(400)
    expect((await request(path + '/calendar', { method: 'PUT', body: { id: ownedCalendar.id } })).status).toBe(200)
    expect(googleCalendarStatus.parse(await (await request(path)).json())).toMatchObject({ status: 'connected', calendar: ownedCalendar })

    harness.expireRefresh()
    const expired = await request(path + '/calendars')
    expect(expired.status).toBe(409)
    expect(await expired.json()).toEqual({ error: { code: 'google_reauth' } })
    harness.outage(true)
    expect((await request(path, { method: 'DELETE' })).status).toBe(503)
    expect(googleCalendarStatus.parse(await (await request(path)).json())).toEqual({ status: 'revoking' })
    expect((await request(path + '/calendars')).status).toBe(404)
    harness.outage(false)
    expect((await request(path, { method: 'DELETE' })).status).toBe(204)
    expect((await request(path, { method: 'DELETE' })).status).toBe(204)
    expect(harness.revoked).toEqual(['synthetic-refresh-main'])
    expect(googleCalendarStatus.parse(await (await request(path)).json())).toEqual({ status: 'disconnected' })
    expect((await harness.database.prepare('SELECT action FROM google_calendar_audit ORDER BY id').all()).results)
      .toEqual(['connected', 'calendar_selected', 'disconnect_started', 'disconnected'].map((action) => ({ action })))
  })

  it('menolak akun berbeda, email belum terverifikasi, dan izin kalender yang tidak lengkap', async () => {
    for (const name of ['mismatch', 'unverified', 'limited']) {
      const { state, code } = await begin(name)
      expect((await request(GOOGLE_COMPLETE_PATH, { method: 'POST', body: { state, code } })).status).toBe(403)
      expect((await request(GOOGLE_COMPLETE_PATH, { method: 'POST', body: { state, code } })).status).toBe(400)
    }
    expect(await harness.database.prepare('SELECT 1 FROM google_calendar_connections').first()).toBeNull()
  })
})
