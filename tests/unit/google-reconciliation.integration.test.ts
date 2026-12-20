import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { agendaPath, googleCalendarPath, googleImportPage, googleSyncStatus } from '../../packages/contracts/src/index'
import { googleTokenVault } from '../../apps/api/src/google/crypto'
import { runScheduledAgendaSync } from '../../apps/api/src/sync/service'
import { ownedCalendar, startGoogleHarness } from '../support/google'

const agenda = agendaPath('office')
const changes = googleCalendarPath('office') + '/changes'
const startsAt = '2090-02-01T09:00:00.000Z'
const endsAt = '2090-02-01T10:00:00.000Z'
const draft = {
  startsAt, endsAt, title: 'Agenda bersama awal', notes: 'Simpan catatan lokal', location: 'Lokasi internal',
}

let h: Awaited<ReturnType<typeof startGoogleHarness>>
let assistant: Awaited<ReturnType<typeof h.credentials>>
let principal: typeof assistant
let cursor: string | null

beforeEach(async () => {
  h = await startGoogleHarness()
  assistant = await h.credentials('assistant')
  principal = await h.credentials('principal')
  cursor = null
  const vault = await googleTokenVault(h.bindings.GOOGLE_TOKEN_KEY)
  await h.database.prepare(`
    INSERT INTO google_calendar_connections(
      subject, workspace_id, google_subject, google_email, refresh_sealed, calendar_id, calendar_name, created_at
    ) VALUES ('assistant', 'office', 'google-assistant', 'assistant@example.invalid', ?, ?, ?, unixepoch())
  `).bind(await vault.seal('synthetic-refresh-reconcile', ['google-refresh', 'assistant', 'office']), ownedCalendar.id, ownedCalendar.name).run()
}, 15_000)
afterEach(async () => { await h?.runtime.dispose() })

function request(path: string, method = 'GET', body?: unknown, actor = assistant) {
  return h.app.request(h.origin + path, {
    method, headers: {
      Origin: h.origin, 'Content-Type': 'application/json',
      'Cf-Access-Jwt-Assertion': actor.jwt, Cookie: `__Host-ayn_session=${actor.token}`,
    }, body: JSON.stringify(body),
  }, h.bindings)
}

function external(fields: Record<string, unknown> = {}) {
  return {
    id: 'review-source', etag: '"source-1"', status: 'confirmed',
    summary: 'Agenda Google', start: { dateTime: startsAt }, end: { dateTime: endsAt }, ...fields,
  }
}

async function pull(items: unknown[]) {
  const next = `review-page-${h.changeCalls.length + 1}`
  h.changePage(cursor, null, Response.json({ items, nextSyncToken: next }))
  await h.database.prepare('UPDATE google_calendar_pull SET next_at = 0').run()
  const response = await request(changes + '/pull', 'POST')
  expect(response.status, await response.clone().text()).toBe(200)
  cursor = next
}

async function localReviews() {
  return googleImportPage.parse(await (await request(changes)).json()).reviews
}

async function publish() {
  const id = crypto.randomUUID()
  expect((await request(agenda, 'POST', { id, ...draft, visibility: 'office' })).status).toBe(201)
  expect((await request(`${agenda}/${id}/google`, 'POST', { consent: true, meet: false })).status).toBe(200)
  const remoteId = [...h.events.keys()].at(-1)!
  expect(remoteId).toBeTruthy()
  return { id, remoteId }
}

async function sourceCopy() {
  await pull([external()])
  const importResponse = await request(changes + '/import', 'POST', { id: 'review-source', etag: '"source-1"', consent: true })
  expect(importResponse.status).toBe(201)
  return (await importResponse.json() as { agendaId: string }).agendaId
}

describe('rekonsiliasi agenda tanpa request Google tambahan', () => {
  it('menahan edit dua sisi, menolak versi basi, menerapkan Google dan melanjutkan push AYN berikutnya', async () => {
    const { id, remoteId } = await publish()
    await pull([{ ...h.events.get(remoteId), status: 'confirmed' }])
    expect(await localReviews()).toEqual([])
    expect((await request(`${agenda}/${id}`, 'PATCH', { ...draft, title: 'Edit di AYN', version: 1 })).status).toBe(200)
    h.updateEvent(remoteId, { summary: 'Edit di Google' })
    await pull([{ ...h.events.get(remoteId), status: 'confirmed' }])
    const [review] = await localReviews()
    expect(review).toMatchObject({
      agendaId: id, localVersion: 2, local: { title: 'Edit di AYN' }, google: { title: 'Edit di Google' },
    })
    const payload: { sync: unknown } = await (await request(`${agenda}/${id}/google`)).json()
    expect(googleSyncStatus.parse(payload.sync).state).toBe('review')
    const pulls = h.changeCalls.length
    const refreshes = h.refreshCount()
    await runScheduledAgendaSync(h.bindings, h.provider)
    expect(h.refreshCount()).toBe(refreshes)

    const decide = (localVersion: number, actor = assistant) => request(changes + '/reconcile', 'POST', {
      agendaId: id, revision: review!.revision, localVersion, choice: 'google',
    }, actor)
    expect((await decide(2, principal)).status).toBe(409)
    expect((await request(`${agenda}/${id}`, 'PATCH', { ...draft, title: 'Edit baru di AYN', version: 2 })).status).toBe(200)
    expect((await decide(2)).status).toBe(409)
    expect((await decide(3)).status).toBe(200)
    expect((await decide(3)).status).toBe(409)
    expect(await localReviews()).toEqual([])
    expect(h.changeCalls).toHaveLength(pulls)
    expect(h.refreshCount()).toBe(refreshes)
    const applied: unknown = await h.database.prepare('SELECT title, notes, location, version FROM agenda_entries WHERE id = ?').bind(id).first()
    expect(applied).toEqual({ title: 'Edit di Google', notes: draft.notes, location: draft.location, version: 4 })

    await runScheduledAgendaSync(h.bindings, h.provider)
    expect(h.eventWrites.map((write) => write.method)).toEqual(['POST'])
    expect((await request(`${agenda}/${id}`, 'PATCH', { ...draft, title: 'Edit setelah keputusan', version: 4 })).status).toBe(200)
    await runScheduledAgendaSync(h.bindings, h.provider)
    expect(h.eventWrites.map((write) => write.method)).toEqual(['POST', 'PATCH'])
    expect(h.events.get(remoteId)?.summary).toBe('Edit setelah keputusan')
  })

  it('mempertahankan salinan lokal saat dipilih, tetapi mengizinkan pembatalan Google berikutnya', async () => {
    const id = await sourceCopy()
    await pull([external()])
    expect(await localReviews()).toEqual([])
    await pull([external({ etag: '"source-2"', summary: 'Google memperbarui salinan' })])
    const [review] = await localReviews()
    expect(review?.google?.title).toBe('Google memperbarui salinan')
    expect((await request(changes + '/reconcile', 'POST', {
      agendaId: id, revision: review!.revision, localVersion: 1, choice: 'local',
    })).status).toBe(200)
    await pull([external({ etag: '"source-2"', summary: 'Google memperbarui salinan' })])
    expect(await localReviews()).toEqual([])
    await pull([{ id: 'review-source', status: 'cancelled' }])
    const [cancellation] = await localReviews()
    expect(cancellation).toMatchObject({ agendaId: id, localVersion: 1, google: null })
    const calls = h.refreshCount()
    expect((await request(changes + '/reconcile', 'POST', {
      agendaId: id, revision: cancellation!.revision, localVersion: 1, choice: 'google',
    })).status).toBe(200)
    expect(await h.database.prepare('SELECT title, status, version FROM agenda_entries WHERE id = ?').bind(id).first())
      .toEqual({ title: 'Agenda Google', status: 'cancelled', version: 2 })
    expect(h.refreshCount()).toBe(calls)
    expect(h.eventWrites).toHaveLength(0)
  })

  it('menghapus usulan privat dan menolak usulan dari epoch sebelum cursor 410', async () => {
    await sourceCopy()
    await pull([external({ etag: '"source-2"', summary: 'Layak ditinjau' })])
    const [review] = await localReviews()
    expect(review?.google?.title).toBe('Layak ditinjau')
    await pull([external({ etag: '"source-3"', visibility: 'private', summary: 'Konten privat sintetis' })])
    expect(await localReviews()).toEqual([])
    expect(await h.database.prepare('SELECT title FROM google_agenda_reviews').all()).toMatchObject({ results: [] })
    await pull([external({ etag: '"source-4"', summary: 'Usulan sebelum reset' })])
    const [old] = await localReviews()
    expect(old?.google?.title).toBe('Usulan sebelum reset')
    h.changePage(cursor, null, new Response(null, { status: 410 }))
    await h.database.prepare('UPDATE google_calendar_pull SET next_at = 0').run()
    expect(await (await request(changes + '/pull', 'POST')).json()).toEqual({ status: 'reset' })
    expect(await localReviews()).toEqual([])
    expect((await request(changes + '/reconcile', 'POST', {
      agendaId: old?.agendaId, revision: old?.revision, localVersion: 1, choice: 'google',
    })).status).toBe(409)
  })
})

it('paginates independent pending reviews at tied timestamps without provider reads or wider visibility', async () => {
  const remote = Array.from({ length: 22 }, (_, i) => external({ id: 'review-fixture-' + i, etag: '"fixture-1"' }))
  await pull(remote)
  const sample = remote as { id: string; etag: string }[]
  for (const item of sample) {
    expect((await request(changes + '/import', 'POST', { id: item.id, etag: item.etag, consent: true })).status).toBe(201)
  }
  await pull(sample.map(item => external({ id: item.id, etag: '"fixture-2"', summary: 'Updated fixture title' })))
  const pulls = h.changeCalls.length
  const refreshes = h.refreshCount()
  const rawLegacy = await (await request(changes)).json() as Record<string, unknown>
  expect(rawLegacy).not.toHaveProperty('nextReview')
  const firstResponse = await request(changes + '?reviewPage=1')
  expect(firstResponse.status).toBe(200)
  const first = googleImportPage.parse(await firstResponse.json())
  expect(first.reviews).toHaveLength(20)
  expect(first.nextReview).toEqual({ start: startsAt, id: first.reviews.at(-1)!.agendaId })
  const cursorQuery = new URLSearchParams({
    reviewPage: '1', afterReviewStart: first.nextReview!.start, afterReviewId: first.nextReview!.id,
  })
  const secondResponse = await request(changes + '?' + cursorQuery)
  expect(secondResponse.status).toBe(200)
  const second = googleImportPage.parse(await secondResponse.json())
  expect(second.reviews).toHaveLength(2)
  expect(second.nextReview).toBeNull()
  const seen = [...first.reviews, ...second.reviews].map(row => row.agendaId)
  expect(seen).toEqual([...new Set(seen)].sort())
  expect((await request(changes + '?' + cursorQuery, 'GET', undefined, principal)).status).toBe(404)
  expect((await request(changes + '?reviewPage=1&afterReviewId=' + first.nextReview!.id)).status).toBe(400)
  cursorQuery.delete('reviewPage')
  expect((await request(changes + '?' + cursorQuery)).status).toBe(400)
  expect(h.changeCalls.length).toBe(pulls)
  expect(h.refreshCount()).toBe(refreshes)
  expect(h.eventWrites).toEqual([])
}, 30_000)
