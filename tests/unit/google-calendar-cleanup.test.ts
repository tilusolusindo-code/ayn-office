import { expect, it, vi } from 'vitest'
import { agendaFingerprint } from '../../apps/api/src/google/agenda-fingerprint'
import type { GoogleEvent } from '../../apps/api/src/google/client'
import { googleTokenVault } from '../../apps/api/src/google/crypto'
import type { SyncJob } from '../../apps/api/src/sync/repository'
import { runAgendaSync } from '../../apps/api/src/sync/service'

const calendar = 'ayn-uat@group.calendar.google.com'
const settings = {
  clientId: 'fixture-client',
  secret: 'fixture-secret',
  redirect: 'https://staging.example.invalid/',
  tokenKey: 'A'.repeat(43),
  allowedCalendarId: calendar,
}

const cancelled: SyncJob = {
  agenda_id: 'fixture-agenda',
  workspace_id: 'fixture-workspace',
  subject: 'fixture-owner',
  generation: 'fixture-generation',
  remote_id: 'fixture-event',
  calendar_id: calendar,
  applied_version: 1,
  version: 2,
  accepted_fingerprint: null,
  request_meet: 0,
  status: 'cancelled',
  title: 'Fixture event',
  starts_at: Date.parse('2026-12-20T08:00:00.000Z'),
  ends_at: Date.parse('2026-12-20T09:00:00.000Z'),
  refresh_sealed: 'intentionally-not-a-credential',
}

function runner(job: SyncJob) {
  return {
    claim: vi.fn(async () => ({ remote_id: job.remote_id })),
    load: vi.fn(async () => job),
    release: vi.fn(async () => {}),
    finish: vi.fn(async () => {}),
    cooldown: vi.fn(async () => {}),
  }
}

function provider(remote: GoogleEvent) {
  const calls: Request[] = []
  const request: typeof fetch = async (input, init) => {
    const req = new Request(input, init)
    calls.push(req)
    if (req.url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'fixture-access' })
    const expectedPath = '/calendar/v3/calendars/' + encodeURIComponent(calendar) + '/events/' + cancelled.remote_id
    if (new URL(req.url).pathname !== expectedPath) return new Response(null, { status: 500 })
    if (req.method === 'GET') return Response.json(remote)
    if (req.method === 'DELETE') return new Response(null, { status: 204 })
    return new Response(null, { status: 500 })
  }
  return { request, calls }
}

async function validJob() {
  const vault = await googleTokenVault(settings.tokenKey)
  return { ...cancelled, refresh_sealed: await vault.seal('fixture-refresh', ['google-refresh', cancelled.subject, cancelled.workspace_id]) }
}

async function originalEvent() {
  const event: GoogleEvent = {
    id: cancelled.remote_id,
    etag: '"fixture-etag"',
    summary: cancelled.title,
    start: { dateTime: new Date(cancelled.starts_at).toISOString() },
    end: { dateTime: new Date(cancelled.ends_at).toISOString() },
  }
  event.extendedProperties = { private: { aynLink: cancelled.remote_id, aynFingerprint: await agendaFingerprint(event) } }
  return event
}

it('blocks stale queue versions targeting any different calendar before opening credentials or sending requests', async () => {
  for (const status of ['scheduled', 'cancelled'] as const) {
    const jobs = runner({ ...cancelled, status, calendar_id: 'old-calendar@group.calendar.google.com' })
    const request = vi.fn<typeof fetch>(async () => new Response(null, { status: 500 }))
    expect(await runAgendaSync(jobs, settings, request)).toBe('processed')
    expect(jobs.release).toHaveBeenCalledWith(cancelled.remote_id, expect.any(String), {
      error: 'remote_conflict', blockedVersion: cancelled.version,
    })
    expect(request).not.toHaveBeenCalled()
    expect(jobs.finish).not.toHaveBeenCalled()
  }
})

it('cancels only the attested, unchanged pinned-calendar event using its current ETag and no notifications', async () => {
  const job = await validJob()
  const jobs = runner(job)
  const { request, calls } = provider(await originalEvent())
  expect(await runAgendaSync(jobs, settings, request)).toBe('processed')
  expect(calls.map((call) => call.method)).toEqual(['POST', 'GET', 'DELETE'])
  const cancellation=calls[2]
  if(!cancellation)throw new Error('Missing expected cancellation request')
  expect(cancellation.headers.get('If-Match')).toBe('"fixture-etag"')
  expect(new URL(cancellation.url).searchParams.get('sendUpdates')).toBe('none')
  expect(jobs.finish).toHaveBeenCalledWith(job, expect.any(String), { meet: 'none', url: null, clearAccepted: true })
})

it('leaves unrelated, externally edited, private, and invited pinned-calendar events untouched', async () => {
  const job = await validJob()
  const remote = await originalEvent()
  for (const event of [
    { ...remote, id: 'another-event' }, { ...remote, extendedProperties: undefined },
    { ...remote, summary: 'Manually edited' }, { ...remote, visibility: 'private' },
    { ...remote, attendees: [{ email: 'fixture-person@example.invalid' }] },
  ]) {
    const jobs = runner(job)
    const { request, calls } = provider(event)
    expect(await runAgendaSync(jobs, settings, request)).toBe('processed')
    expect(calls.map((call) => call.method)).toEqual(['POST', 'GET'])
    expect(jobs.release).toHaveBeenCalledWith(job.remote_id, expect.any(String), { error: 'remote_conflict', blockedVersion: job.version })
    expect(jobs.finish).not.toHaveBeenCalled()
  }
})
