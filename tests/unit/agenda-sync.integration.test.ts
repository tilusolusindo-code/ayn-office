import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { agendaBriefing, agendaPath, googleSyncStatus } from '../../packages/contracts/src/index'
import { googleTokenVault } from '../../apps/api/src/google/crypto'
import { runScheduledAgendaSync } from '../../apps/api/src/sync/service'
import { ownedCalendar, startGoogleHarness } from '../support/google'

const path = agendaPath('office')
const from = '2028-02-01T00:00:00.000Z'
const to = '2028-02-02T00:00:00.000Z'
const dateRange = new URLSearchParams({ from, to })
const draft = {
  title: 'Rapat AYN sintetis',
  startsAt: '2028-02-01T09:00:00.000Z',
  endsAt: '2028-02-01T10:00:00.000Z',
  location: 'Lokasi internal',
  notes: 'Catatan internal',
}

let harness: Awaited<ReturnType<typeof startGoogleHarness>>
let assistant: Awaited<ReturnType<typeof harness.credentials>>
let principal: Awaited<ReturnType<typeof harness.credentials>>

beforeAll(async () => {
  harness = await startGoogleHarness()
  assistant = await harness.credentials('assistant')
  principal = await harness.credentials('principal')
  const vault = await googleTokenVault(harness.bindings.GOOGLE_TOKEN_KEY)
  const sealed = await vault.seal('synthetic-refresh-sync', ['google-refresh', 'assistant', 'office'])
  await harness.database.prepare(`
    INSERT INTO google_calendar_connections(
      subject, workspace_id, google_subject, google_email, refresh_sealed, calendar_id, calendar_name, created_at
    ) VALUES ('assistant', 'office', 'google-assistant', 'assistant@example.invalid', ?, ?, ?, unixepoch())
  `).bind(sealed, ownedCalendar.id, ownedCalendar.name).run()
}, 15_000)
afterAll(async () => { await harness?.runtime.dispose() })

function request(url: string, method = 'GET', body?: unknown, actor = assistant) {
  return harness.app.request(harness.origin + url, {
    method,
    headers: {
      Origin: harness.origin, 'Cf-Access-Jwt-Assertion': actor.jwt,
      Cookie: `__Host-ayn_session=${actor.token}`, 'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  }, harness.bindings)
}

async function entry(visibility = 'office', actor = assistant) {
  const id = crypto.randomUUID()
  const response = await request(path, 'POST', { ...draft, visibility, id }, actor)
  expect(response.status).toBe(201)
  return { id, endpoint: `${path}/${id}/google` }
}

async function status(url: string, actor = assistant) {
  const result: { sync: unknown } = await (await request(url, 'GET', undefined, actor)).json()
  return googleSyncStatus.parse(result.sync)
}

describe('Sinkronisasi agenda dan briefing harian', () => {
  it('membatasi publikasi ke agenda bersama dengan persetujuan eksplisit', async () => {
    const personal = await entry('principal', principal)
    expect((await request(personal.endpoint, 'POST', { consent: true, meet: true }, principal)).status).toBe(404)
    expect((await request(personal.endpoint)).status).toBe(404)
    const shared = await entry()
    expect((await request(shared.endpoint, 'POST', { consent: false, meet: true })).status).toBe(400)
    expect((await request(shared.endpoint, 'POST', { consent: true, meet: true }, principal)).status).toBe(409)
    expect(harness.eventWrites).toHaveLength(0)

    const assistantBrief = agendaBriefing.parse(await (await request(`${path}/briefing?${dateRange}`)).json())
    const principalBrief = agendaBriefing.parse(await (await request(`${path}/briefing?${dateRange}`, 'GET', undefined, principal)).json())
    expect(assistantBrief).toMatchObject({ scheduled: 1, conflicts: 0, cancelled: 0 })
    expect(principalBrief).toMatchObject({ scheduled: 2, conflicts: 2, cancelled: 0 })
  })

  it('menerbitkan satu event, merekonsiliasi Meet, lalu mengubah dan membatalkan event yang sama', async () => {
    const shared = await entry()
    const link = await request(shared.endpoint, 'POST', { consent: true, meet: true })
    expect(link.status, await link.clone().text()).toBe(200)
    expect(await status(shared.endpoint)).toMatchObject({ state: 'synced', meet: 'pending' })
    const [remoteId] = harness.events.keys()
    expect(remoteId).toMatch(/^[a-f0-9]{32}$/)
    const event = harness.eventWrites[0]?.event
    expect(event).toMatchObject({
      id: remoteId, summary: draft.title,
      start: { dateTime: draft.startsAt }, end: { dateTime: draft.endsAt },
      conferenceData: { createRequest: { requestId: remoteId } },
    })
    expect(event).not.toHaveProperty('description')
    expect(event).not.toHaveProperty('location')
    expect(event).not.toHaveProperty('attendees')
    expect((await request(shared.endpoint, 'POST', { consent: true, meet: true })).status).toBe(409)

    const meetUrl = 'https://meet.google.com/abc-defg-hij'
    harness.updateEvent(remoteId!, { hangoutLink: meetUrl, conferenceData: { createRequest: { status: { statusCode: 'success' } } } })
    await harness.database.prepare('UPDATE agenda_google_sync SET next_attempt_at = 0 WHERE agenda_id = ?').bind(shared.id).run()
    await runScheduledAgendaSync(harness.bindings, harness.provider)
    expect(await status(shared.endpoint, principal)).toMatchObject({ meet: 'ready', meetUrl, canManage: false })
    expect(harness.eventWrites.map((item) => item.method)).toEqual(['POST'])

    const next = { ...draft, startsAt: '2028-02-01T13:00:00.000Z', endsAt: '2028-02-01T14:00:00.000Z', version: 1 }
    expect((await request(`${path}/${shared.id}`, 'PATCH', next, principal)).status).toBe(200)
    expect(await status(shared.endpoint)).toMatchObject({ state: 'queued' })
    await Promise.all([runScheduledAgendaSync(harness.bindings, harness.provider), runScheduledAgendaSync(harness.bindings, harness.provider)])
    expect(harness.events.get(remoteId!)?.start?.dateTime).toBe(next.startsAt)
    expect(harness.eventWrites.map((item) => item.method)).toEqual(['POST', 'PATCH'])

    expect((await request(`${path}/${shared.id}/cancel`, 'POST', { version: 2 })).status).toBe(200)
    expect(await status(shared.endpoint)).toMatchObject({ meetUrl: null })
    await runScheduledAgendaSync(harness.bindings, harness.provider)
    expect(harness.events.has(remoteId!)).toBe(false)
    expect(harness.eventWrites.map((item) => item.method)).toEqual(['POST', 'PATCH', 'DELETE'])
    expect(await status(shared.endpoint)).toMatchObject({ state: 'cancelled', meet: 'none' })
  })

  it('memakai satu refresh untuk satu batch dan melewati perubahan catatan lokal tanpa request Google', async () => {
    const first = await entry()
    const second = await entry()
    harness.eventsOffline(true)
    for (const item of [first, second]) {
      expect((await request(item.endpoint, 'POST', { consent: true, meet: false })).status).toBe(200)
    }
    harness.eventsOffline(false)
    await harness.database.prepare("UPDATE agenda_google_sync SET next_attempt_at = 0 WHERE last_error = 'temporary'").run()
    const before = harness.refreshCount()
    await runScheduledAgendaSync(harness.bindings, harness.provider)
    expect(harness.refreshCount() - before).toBe(1)
    expect(harness.events.size).toBe(2)

    const writes = harness.eventWrites.length
    for (const item of [first, second]) {
      const response = await request(`${path}/${item.id}`, 'PATCH', { ...draft, notes: 'Koreksi lokal', version: 1 })
      expect(response.status).toBe(200)
      expect(await status(item.endpoint)).toMatchObject({ state: 'synced' })
    }
    await runScheduledAgendaSync(harness.bindings, harness.provider)
    expect(harness.refreshCount() - before).toBe(1)
    expect(harness.eventWrites).toHaveLength(writes)

    for (const item of [first, second]) {
      expect((await request(`${path}/${item.id}/cancel`, 'POST', { version: 2 })).status).toBe(200)
    }
    await runScheduledAgendaSync(harness.bindings, harness.provider)
    expect(harness.events.size).toBe(0)
  })

  it('mencoba kembali kegagalan sementara dan tidak menimpa perubahan Google', async () => {
    const shared = await entry()
    harness.eventsOffline(true)
    expect((await request(shared.endpoint, 'POST', { consent: true, meet: false })).status).toBe(200)
    expect(await status(shared.endpoint)).toMatchObject({ state: 'retry' })
    harness.eventsOffline(false)
    await runScheduledAgendaSync(harness.bindings, harness.provider)
    expect(harness.events.size).toBe(0)
    expect((await request(shared.endpoint + '/retry', 'POST')).status).toBe(200)
    expect(await status(shared.endpoint)).toMatchObject({ state: 'synced' })
    const [id] = harness.events.keys()
    harness.updateEvent(id!, { summary: 'Perubahan eksternal sintetis' })
    expect((await request(`${path}/${shared.id}`, 'PATCH', { ...draft, title: 'Versi AYN', version: 1 })).status).toBe(200)
    await runScheduledAgendaSync(harness.bindings, harness.provider)
    expect(await status(shared.endpoint)).toMatchObject({ state: 'conflict' })
    expect(harness.events.get(id!)?.summary).toBe('Perubahan eksternal sintetis')
    expect((await request(shared.endpoint + '/retry', 'POST', undefined, principal)).status).toBe(404)

    await harness.database.prepare("UPDATE mandates SET revoked_at = unixepoch() WHERE id = 'assistant-mandate'").run()
    const writes = harness.eventWrites.length
    await runScheduledAgendaSync(harness.bindings, harness.provider)
    expect(harness.eventWrites).toHaveLength(writes)
    expect(await status(shared.endpoint, principal)).toMatchObject({ state: 'paused' })
  })
})
