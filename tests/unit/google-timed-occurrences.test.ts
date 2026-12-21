import { describe, expect, it, vi } from 'vitest'
import { readTimedGoogleOccurrences } from '../../apps/api/src/google/recurrence'

const pin = 'aynuatfixture@group.calendar.google.com'
const input = {
  pinnedSecondaryCalendarId: pin, connectionCalendarId: pin, seriesId: 'series',
  from: '2090-01-01T00:00:00+07:00', toExclusive: '2090-01-04T00:00:00+07:00',
}
const dateTime = (value: string) => ({ dateTime: value })
const parent = {
  id: 'series', status: 'confirmed', visibility: 'default', recurrence: ['RRULE:FREQ=DAILY'],
  start: dateTime('2090-01-01T09:00:00+07:00'), end: dateTime('2090-01-01T10:00:00+07:00'),
}
const active = {
  id: 'moved-instance', recurringEventId: 'series', status: 'confirmed', summary: 'Rapat sintetis', etag: '"v1"',
  originalStartTime: dateTime('2090-01-01T09:00:00+07:00'),
  start: dateTime('2090-01-02T14:00:00+07:00'), end: dateTime('2090-01-02T15:00:00+07:00'),
}
const cancelled = {
  id: 'cancelled-instance', recurringEventId: 'series', status: 'cancelled',
  originalStartTime: dateTime('2090-01-03T09:00:00+07:00'), summary: 'must never surface',
}
const read = (...responses: unknown[]) => vi.fn<(url: URL) => Promise<unknown>>(async () => responses.shift())

describe('bounded timed Google Calendar occurrences', () => {
  it('reads only the exact pinned calendar/series and handles moved and cancelled exceptions across two pages', async () => {
    const get = read(parent, { items: [active], nextPageToken: 'opaque/+?token' }, { items: [cancelled] })
    const result = await readTimedGoogleOccurrences(input, get)
    expect(result).toEqual({
      complete: true, occurrences: [{
        eventId: active.id, key: JSON.stringify([pin, 'series', '2090-01-01T02:00:00.000Z']),
        originalStartAt: '2090-01-01T02:00:00.000Z', status: 'confirmed', etag: '"v1"',
        title: 'Rapat sintetis', startsAt: '2090-01-02T07:00:00.000Z', endsAt: '2090-01-02T08:00:00.000Z',
      }, {
        eventId: cancelled.id, key: JSON.stringify([pin, 'series', '2090-01-03T02:00:00.000Z']),
        originalStartAt: '2090-01-03T02:00:00.000Z', status: 'cancelled',
      }],
    })
    const urls = get.mock.calls.map(([url]) => url)
    expect(urls.map(url => url.origin)).toEqual(Array(3).fill('https://www.googleapis.com'))
    expect(urls.map(url => url.pathname)).toEqual([
      '/calendar/v3/calendars/' + encodeURIComponent(pin) + '/events/series',
      ...Array(2).fill('/calendar/v3/calendars/' + encodeURIComponent(pin) + '/events/series/instances'),
    ])
    expect(urls[2]?.searchParams.get('pageToken')).toBe('opaque/+?token')
    expect(Object.fromEntries([...urls[1]!.searchParams].filter(([name]) => name !== 'fields'))).toEqual({
      timeMin: '2089-12-31T17:00:00.000Z', timeMax: '2090-01-03T17:00:00.000Z', showDeleted: 'true', maxResults: '40',
    })
    expect(urls.every(url => !/attendees|description|location/u.test(url.searchParams.get('fields') ?? ''))).toBe(true)
  })

  it('reuses the occurrence identity when Google moves the time or uses a different date offset spelling', async () => {
    const first = await readTimedGoogleOccurrences(input, read(parent, { items: [active] }))
    const second = await readTimedGoogleOccurrences(input, read(parent, { items: [{
      ...active, id: 'updated-instance', originalStartTime: dateTime('2090-01-01T02:00:00Z'),
      start: dateTime('2090-01-02T16:00:00+07:00'), end: dateTime('2090-01-02T17:00:00+07:00'),
    }] }))
    expect(first.occurrences[0]?.key).toBe(second.occurrences[0]?.key)
    expect(first.occurrences[0]).not.toEqual(second.occurrences[0])
  })

  it('never calls the supplied transport when the calendar pin or window is incompatible', async () => {
    const get = read()
    for (const request of [
      { ...input, pinnedSecondaryCalendarId: 'primary', connectionCalendarId: 'primary' },
      { ...input, connectionCalendarId: 'another@group.calendar.google.com' },
    ]) await expect(readTimedGoogleOccurrences(request, get)).rejects.toMatchObject({ reason: 'calendar_not_pinned' })
    for (const request of [
      { ...input, seriesId: '..' }, { ...input, toExclusive: '2090-03-01T00:00:00Z' },
      { ...input, from: '2090-01-01T00:00:00.001Z' },
    ]) await expect(readTimedGoogleOccurrences(request, get)).rejects.toMatchObject({ reason: 'invalid_window' })
    expect(get).not.toHaveBeenCalled()
  })

  it('does not request instances for private, non-recurring, date-only or AYN-managed parents', async () => {
    for (const item of [
      { ...parent, visibility: 'private' }, { ...parent, recurrence: [] },
      { ...parent, start: { date: '2090-01-01' } },
      { ...parent, extendedProperties: { private: { aynLink: 'source' } } },
    ]) {
      const get = read(item)
      await expect(readTimedGoogleOccurrences(input, get)).rejects.toMatchObject({ reason: 'series_not_available' })
      expect(get).toHaveBeenCalledTimes(1)
    }
  })

  it('does not expose private, date-only, managed or out-of-window instances', async () => {
    const start = (hour: number) => dateTime(`2090-01-01T1${hour}:00:00+07:00`)
    const get = read(parent, { items: [
      { ...active, id: 'a', originalStartTime: start(1), visibility: 'private' },
      { ...active, id: 'b', originalStartTime: { date: '2090-01-01' } },
      { ...active, id: 'c', originalStartTime: start(3), extendedProperties: { private: { aynFingerprint: 'source' } } },
      { ...active, id: 'd', originalStartTime: start(4), start: dateTime(input.toExclusive), end: dateTime('2090-01-04T01:00:00+07:00') },
    ] })
    expect(await readTimedGoogleOccurrences(input, get)).toEqual({ occurrences: [], complete: true })
  })

  it('reports truncation after two pages without returning a provider cursor', async () => {
    const get = read(parent, { items: [], nextPageToken: 'one' }, { items: [], nextPageToken: 'two' })
    expect(await readTimedGoogleOccurrences(input, get)).toEqual({ complete: false, occurrences: [] })
    expect(get).toHaveBeenCalledTimes(3)
  })

  it('fails closed on ambiguous instances, invalid pagination, or foreign parent identifiers', async () => {
    for (const pages of [
      [{ items: [active, { ...active, id: 'other-occurrence' }] }],
      [{ items: [active, { ...active, originalStartTime: cancelled.originalStartTime }] }],
      [{ items: [{ ...active, recurringEventId: 'other-series' }] }],
      [{ items: [], nextPageToken: null }],
      [{ items: [], nextPageToken: 'same' }, { items: [], nextPageToken: 'same' }],
    ]) {
      await expect(readTimedGoogleOccurrences(input, read(parent, ...pages))).rejects.toMatchObject({ reason: 'invalid_provider_page' })
    }
  })
})
