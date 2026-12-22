import { expect, it, vi } from 'vitest'
import { googleClient } from '../../apps/api/src/google/client'
import { googleTokenVault } from '../../apps/api/src/google/crypto'
import type { googleImportRepository } from '../../apps/api/src/google/import-repository'
import { pullGoogleCalendar } from '../../apps/api/src/google/import-service'

const calendar = 'fixture-group@group.calendar.google.com'
const endpoint = '/calendar/v3/calendars/' + encodeURIComponent(calendar) + '/events'
const settings = {
  clientId: 'synthetic-client', secret: 'synthetic-secret', redirect: 'https://synthetic.example.invalid/',
  tokenKey: 'a'.repeat(43), allowedCalendarId: calendar,
}
const cursor = { sync_token: 'fixture-sync', page_token: 'fixture-page' }

function transport(...pages: unknown[]) {
  const eventCalls: URL[] = []
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input))
    if (url.href === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'mock' })
    expect(url.origin).toBe('https://www.googleapis.com')
    expect(url.pathname).toBe(endpoint)
    eventCalls.push(url)
    return Response.json(pages.shift())
  })
  return { fetcher, eventCalls }
}

it('rejects malformed explicit pagination fields even if a companion cursor appears valid', async () => {
  for (const body of [
    null, [],
    { items: [], nextPageToken: '', nextSyncToken: 'would-skip-rest-of-page' },
    { items: [], nextPageToken: null, nextSyncToken: 'would-skip-rest-of-page' },
    { items: [], nextPageToken: 'another-page', nextSyncToken: 12 },
    { items: [], nextPageToken: 'x'.repeat(4097), nextSyncToken: 'would-skip-rest-of-page' },
    { items: {}, nextSyncToken: 'would-skip-rest-of-page' },
    { items: [], nextSyncToken: 'x', nextPageToken: 'y' },
    { items: [], nextPageToken: cursor.page_token },
  ]) {
    const { fetcher } = transport(body)
    await expect(googleClient(settings, fetcher).changes('synthetic-refresh', calendar, cursor))
      .rejects.toMatchObject({ reason: 'unavailable' })
  }
})

it('releases the pull lease without staging any changes; retries from the previous cursor pair', async () => {
  const { fetcher, eventCalls } = transport(
    { items: [{ id: 'fixture-event', status: 'cancelled' }], nextPageToken: 42, nextSyncToken: 'skip' },
    { items: [], nextSyncToken: 'fixture-final' },
  )
  const identity = { subject: 'fixture-owner', workspace: 'fixture-workspace' }
  const vault = await googleTokenVault(settings.tokenKey)
  const refresh_sealed = await vault.seal('synthetic-refresh', ['google-refresh', identity.subject, identity.workspace])
  const claim = vi.fn(async (lease: string) => {
    expect(lease).not.toBe('')
    return { ...cursor, calendar_id: calendar, refresh_sealed, epoch: 1 }
  })
  const stage = vi.fn(async () => true)
  const release = vi.fn(async () => undefined)
  // Only the methods involved in the two leased pull branches are provided.
  const repository = { claim, stage, release } as unknown as ReturnType<typeof googleImportRepository>

  await expect(pullGoogleCalendar(repository, settings, fetcher, identity))
    .rejects.toMatchObject({ reason: 'unavailable' })
  expect(stage).not.toHaveBeenCalled()
  expect(release).toHaveBeenCalledExactlyOnceWith(claim.mock.calls[0]?.[0], 60)

  await expect(pullGoogleCalendar(repository, settings, fetcher, identity))
    .resolves.toEqual({ status: 'current' })
  expect(eventCalls.map(url => [url.searchParams.get('syncToken'), url.searchParams.get('pageToken')]))
    .toEqual([['fixture-sync', 'fixture-page'], ['fixture-sync', 'fixture-page']])
  expect(stage).toHaveBeenCalledExactlyOnceWith(expect.any(String), 1, [], null, 'fixture-final', [])
})
