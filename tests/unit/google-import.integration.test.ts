import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { agendaPath, googleCalendarPath, googleImportPage } from '../../packages/contracts/src/index'
import { googleTokenVault } from '../../apps/api/src/google/crypto'
import { runScheduledAgendaSync } from '../../apps/api/src/sync/service'
import { ownedCalendar, startGoogleHarness } from '../support/google'

const base = googleCalendarPath('office')
const changes = base + '/changes'
const start = '2090-01-02T09:00:00.000Z'
const end = '2090-01-02T10:00:00.000Z'
const event = (id: string, fields: Record<string, unknown> = {}) => ({
  id, etag: `"${id}-1"`, status: 'confirmed', eventType: 'default', visibility: 'default',
  summary: `Agenda Google ${id}`, start: { dateTime: start }, end: { dateTime: end }, ...fields,
})

let h: Awaited<ReturnType<typeof startGoogleHarness>>
let assistant: Awaited<ReturnType<typeof h.credentials>>
let principal: typeof assistant

beforeAll(async () => {
  h = await startGoogleHarness()
  assistant = await h.credentials('assistant')
  principal = await h.credentials('principal')
  const vault = await googleTokenVault(h.bindings.GOOGLE_TOKEN_KEY)
  await h.database.prepare(`
    INSERT INTO google_calendar_connections(
      subject, workspace_id, google_subject, google_email, refresh_sealed, calendar_id, calendar_name, created_at
    ) VALUES ('assistant', 'office', 'google-assistant', 'assistant@example.invalid', ?, ?, ?, unixepoch())
  `).bind(await vault.seal('synthetic-refresh-import', ['google-refresh', 'assistant', 'office']), ownedCalendar.id, ownedCalendar.name).run()
}, 15_000)

afterAll(async () => { await h?.runtime.dispose() })

function request(path: string, method = 'GET', body?: unknown, actor = assistant, origin = h.origin, calendarPin?: string) {
  return h.app.request(h.origin + path, {
    method, headers: {
      Origin: origin, 'Content-Type': 'application/json',
      'Cf-Access-Jwt-Assertion': actor.jwt, Cookie: `__Host-ayn_session=${actor.token}`,
    }, body: JSON.stringify(body),
  }, { ...h.bindings, GOOGLE_ALLOWED_CALENDAR_ID: calendarPin })
}

async function allowPull() {
  await h.database.prepare('UPDATE google_calendar_pull SET next_at = 0').run()
}

async function previews() {
  return googleImportPage.parse(await (await request(changes)).json())
}

describe('impor Google terotorisasi dan efisien', () => {
  it('mengambil satu halaman per permintaan dan hanya meninjau entri yang layak', async () => {
    expect((await request(changes, 'GET', undefined, principal)).status).toBe(404)
    expect((await request(changes + '/pull', 'POST', undefined, assistant, 'https://other.example.invalid')).status).toBe(403)
    h.changePage(null, null, Response.json({
      items: [
        event('copy', { description: 'Jangan disimpan', location: 'Rahasia', attendees: [{ email: 'hidden@example.invalid' }] }),
        event('secret', { visibility: 'private' }),
        event('recurs', { recurringEventId: 'series' }),
        event('all-day', { start: { date: '2090-01-02' }, end: { date: '2090-01-03' } }),
        event('managed', { extendedProperties: { private: { aynLink: 'any' } } }),
      ],
      nextPageToken: 'initial-next',
    }))
    const sameTime = await Promise.all([request(changes + '/pull', 'POST'), request(changes + '/pull', 'POST')])
    expect(sameTime.map((res) => res.status).sort()).toEqual([200, 429])
    expect(await sameTime.find((response) => response.ok)!.json()).toEqual({ status: 'more' })
    expect(h.changeCalls).toHaveLength(1)
    expect(await previews()).toEqual({
      entries: [{ id: 'copy', etag: '"copy-1"', title: 'Agenda Google copy', startsAt: start, endsAt: end }],
      next: null, moreFromGoogle: true, reviews: [],
    })
    const wrongPin = 'wrong-group@group.calendar.google.com'
    const wrong = await request(base, 'GET', undefined, assistant, h.origin, wrongPin)
    expect(wrong.status).toBe(200)
    expect(await wrong.json()).toMatchObject({ status: 'connected', calendar: null })
    expect((await request(changes, 'GET', undefined, assistant, h.origin, wrongPin)).status).toBe(404)
    expect((await request(changes + '/import', 'POST', {
      id: 'copy', etag: '"copy-1"', consent: true,
    }, assistant, h.origin, wrongPin)).status).toBe(409)
    expect(h.changeCalls).toHaveLength(1)
    expect(h.changeCalls[0]?.get('maxResults')).toBe('40')
    expect(h.changeCalls[0]?.get('fields')).not.toContain('description')
    expect(await h.database.prepare('SELECT COUNT(*) AS n FROM agenda_entries').first<number>('n')).toBe(0)

    h.changePage(null, 'initial-next', Response.json({ items: [event('change'), event('delete')], nextSyncToken: 'sync-one' }))
    await allowPull()
    expect(await (await request(changes + '/pull', 'POST')).json()).toEqual({ status: 'current' })
    expect(h.changeCalls[1]?.get('pageToken')).toBe('initial-next')
    expect(h.changeCalls[1]?.has('syncToken')).toBe(false)
    expect(h.changeCalls[0]?.get('fields')).toBe(h.changeCalls[1]?.get('fields'))
  })

  it('membuat salinan bersama sekali saja dengan persetujuan dan versi pratinjau yang cocok', async () => {
    const body = { id: 'copy', etag: '"copy-1"', consent: true }
    expect((await request(changes + '/import', 'POST', { ...body, consent: false })).status).toBe(400)
    expect((await request(changes + '/import', 'POST', { ...body, etag: '"old"' })).status).toBe(409)
    const imports = await Promise.all([request(changes + '/import', 'POST', body), request(changes + '/import', 'POST', body)])
    expect(imports.map((response) => response.status).sort()).toEqual([200, 201])
    const ids = await Promise.all(imports.map((response) => response.json()))
    expect(ids[0]).toEqual(ids[1])
    const imported = ids[0] as { agendaId: string }
    expect((await request(`${agendaPath('office')}/${imported.agendaId}/google`, 'POST', { consent: true, meet: false })).status).toBe(409)
    const agenda = await h.database.prepare('SELECT title, location, notes, visibility FROM agenda_entries').first()
    expect(agenda).toEqual({ title: 'Agenda Google copy', location: '', notes: '', visibility: 'office' })
    expect((await previews()).entries.some((item) => item.id === 'copy')).toBe(false)
    expect(h.changeCalls).toHaveLength(2)
    expect(h.eventWrites).toHaveLength(0)
  })

  it('meneruskan sync token per halaman, menghapus preview batal dan memulihkan cursor 410 tanpa impor ulang', async () => {
    h.changePage('sync-one', null, Response.json({
      items: [{ id: 'delete', status: 'cancelled' }, event('change', { etag: '"change-2"', summary: 'Jadwal diperbarui' })],
      nextPageToken: 'delta-next',
    }))
    await allowPull()
    expect(await (await request(changes + '/pull', 'POST')).json()).toEqual({ status: 'more' })
    expect((await previews()).entries).toEqual([
      { id: 'change', etag: '"change-2"', title: 'Jadwal diperbarui', startsAt: start, endsAt: end },
    ])
    expect((await request(changes + '/import', 'POST', {
      id: 'change', etag: '"change-1"', consent: true,
    })).status).toBe(409)
    h.changePage('sync-one', 'delta-next', Response.json({ items: [event('new')], nextSyncToken: 'sync-two' }))
    await allowPull()
    expect(await (await request(changes + '/pull', 'POST')).json()).toEqual({ status: 'current' })
    expect(h.changeCalls[3]?.get('pageToken')).toBe('delta-next')
    expect(h.changeCalls[3]?.get('syncToken')).toBe('sync-one')

    h.changePage('sync-two', null, new Response(null, { status: 410 }))
    await allowPull()
    expect(await (await request(changes + '/pull', 'POST')).json()).toEqual({ status: 'reset' })
    expect(h.changeCalls).toHaveLength(5)
    expect((await previews()).entries).toEqual([])
    expect((await request(changes + '/import', 'POST', {
      id: 'new', etag: '"new-1"', consent: true,
    })).status).toBe(409)

    h.changePage(null, null, Response.json({
      items: [event('copy'), event('fresh')], nextSyncToken: 'sync-fresh',
    }))
    await allowPull()
    expect(await (await request(changes + '/pull', 'POST')).json()).toEqual({ status: 'current' })
    expect((await previews()).entries.map((item) => item.id)).toEqual(['fresh'])
    expect(h.changeCalls[5]?.has('syncToken')).toBe(false)
    expect(await h.database.prepare('SELECT COUNT(*) AS n FROM google_calendar_candidates').first<number>('n')).toBe(1)
  })

  it('mematuhi Retry-After Google pada penarikan, pembuatan agenda dan Cron akun yang sama', async () => {
    h.changePage('sync-fresh', null, new Response(null, { status: 429, headers: { 'Retry-After': '180' } }))
    await allowPull()
    const limited = await request(changes + '/pull', 'POST')
    expect(limited.status).toBe(429)
    expect(limited.headers.get('Retry-After')).toBe('180')
    expect((await request(changes + '/pull', 'POST')).status).toBe(429)
    expect(h.changeCalls).toHaveLength(7)

    const id = crypto.randomUUID()
    expect((await request(agendaPath('office'), 'POST', {
      id, startsAt: start, endsAt: end, title: 'Agenda tertahan', notes: '', location: '', visibility: 'office',
    })).status).toBe(201)
    const calls = h.refreshCount()
    expect((await request(`${agendaPath('office')}/${id}/google`, 'POST', { consent: true, meet: false })).status).toBe(200)
    await runScheduledAgendaSync(h.bindings, h.provider)
    expect(h.refreshCount()).toBe(calls)
    expect(h.eventWrites).toHaveLength(0)
  })
})
