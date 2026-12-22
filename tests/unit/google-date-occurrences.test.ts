import { describe, expect, it, vi } from 'vitest'
import { readAllDayGoogleOccurrences } from '../../apps/api/src/google/date-occurrences'

const id = 'fixture@group.calendar.google.com'
const input = {
  pinnedSecondaryCalendarId: id, connectionCalendarId: id, verifiedCalendar: { id, timeZone: 'Asia/Jakarta' },
  seriesId: 'series', fromDate: '2092-02-28', toDateExclusive: '2092-03-04',
}
const parent = {
  id: 'series', status: 'confirmed', recurrence: ['RRULE:FREQ=DAILY'],
  start: { date: '2092-02-28' }, end: { date: '2092-02-29' },
}
const moved = {
  id: 'moved', recurringEventId: 'series', status: 'confirmed', summary: 'Agenda seharian', etag: '"fixture-etag"',
  originalStartTime: { date: '2092-02-28' }, start: { date: '2092-02-29' }, end: { date: '2092-03-03' },
}
const cancelled = {
  id: 'cancelled', recurringEventId: 'series', status: 'cancelled', originalStartTime: { date: '2092-03-01' },
  summary: 'Do not render',
}
const read = (...values: unknown[]) => vi.fn<(url: URL) => Promise<unknown>>(async () => values.shift())

describe('bounded pinned Google all-day recurring candidate reader', () => {
  it('pins every GET and preserves leap day, exclusive end, and an original date for a moved instance', async () => {
    const get = read(parent, { items: [moved], nextPageToken: 'private/?cursor' }, { items: [cancelled] })
    const rows = await readAllDayGoogleOccurrences(input, get)
    expect(rows).toEqual({ complete: true, occurrences: [{
      key: JSON.stringify([id, 'series', '2092-02-28']), eventId: 'moved', originalStartDate: '2092-02-28',
      status: 'confirmed', title: 'Agenda seharian', etag: '"fixture-etag"',
      startDate: '2092-02-29', endDateExclusive: '2092-03-03',
    }, {
      key: JSON.stringify([id, 'series', '2092-03-01']), eventId: 'cancelled', originalStartDate: '2092-03-01',
      status: 'cancelled',
    }] })
    const urls = get.mock.calls.map(([url]) => url)
    expect(urls.map(url => url.origin)).toEqual(Array(3).fill('https://www.googleapis.com'))
    expect(urls.map(url => url.pathname)).toEqual([
      '/calendar/v3/calendars/' + encodeURIComponent(id) + '/events/series',
      ...Array(2).fill('/calendar/v3/calendars/' + encodeURIComponent(id) + '/events/series/instances'),
    ])
    expect(urls[2]?.searchParams.get('pageToken')).toBe('private/?cursor')
    expect(Object.fromEntries([...urls[1]!.searchParams].filter(([name]) => name !== 'fields'))).toEqual({
      timeMin: '2092-02-28T00:00:00+07:00', timeMax: '2092-03-04T00:00:00+07:00', timeZone: 'Asia/Jakarta',
      showDeleted: 'true', maxResults: '40',
    })
    expect(urls.every(url => !/attendees|description|location/u.test(url.searchParams.get('fields') ?? ''))).toBe(true)
  })

  it('retains identity if the date range and raw provider occurrence ID change', async () => {
    const first = await readAllDayGoogleOccurrences(input, read(parent, { items: [moved] }))
    const second = await readAllDayGoogleOccurrences(input, read(parent, { items: [{
      ...moved, id: 'replacement-occurrence', start: { date: '2092-03-02' }, end: { date: '2092-03-04' },
    }] }))
    expect(first.occurrences[0]?.key).toBe(second.occurrences[0]?.key)
    expect(first.occurrences[0]).not.toEqual(second.occurrences[0])
  })

  it('requires exact owned-calendar metadata and WIB, with strict 32-day date-only windows before any read', async () => {
    const get = read()
    for (const selection of [{ ...input, connectionCalendarId: 'primary' }, { ...input, verifiedCalendar: { id: 'another', timeZone: 'Asia/Jakarta' } }]) {
      await expect(readAllDayGoogleOccurrences(selection, get)).rejects.toMatchObject({ reason: 'calendar_not_pinned' })
    }
    for (const timeZone of [null, 'UTC', 'Asia/Makassar']) {
      await expect(readAllDayGoogleOccurrences({ ...input, verifiedCalendar: { id, timeZone } }, get))
        .rejects.toMatchObject({ reason: 'calendar_timezone_unsupported' })
    }
    for (const window of [
      { ...input, fromDate: '2091-02-29' }, { ...input, fromDate: '2092-02-28T00:00:00+07:00' },
      { ...input, toDateExclusive: '2092-04-01' }, { ...input, seriesId: '..' },
    ]) await expect(readAllDayGoogleOccurrences(window, get)).rejects.toMatchObject({ reason: 'invalid_window' })
    expect(get).not.toHaveBeenCalled()
  })

  it('does not fetch instances for private, mixed, non-recurring or AYN-managed parents', async () => {
    for (const fixture of [
      { ...parent, visibility: 'private' }, { ...parent, recurrence: [] },
      { ...parent, start: { date: '2092-02-28', dateTime: '2092-02-28T08:00:00+07:00' } },
      { ...parent, extendedProperties: { private: { aynLink: 'test' } } },
    ]) {
      const get = read(fixture)
      await expect(readAllDayGoogleOccurrences(input, get)).rejects.toMatchObject({ reason: 'series_not_available' })
      expect(get).toHaveBeenCalledTimes(1)
    }
  })

  it('applies half-open civil overlap and omits private, mixed date/timestamp or managed occurrences', async () => {
    const rows = [
      { ...moved, id: 'private', originalStartTime: { date: '2092-02-23' }, visibility: 'private' },
      { ...moved, id: 'managed', originalStartTime: { date: '2092-02-24' }, extendedProperties: { private: { aynFingerprint: 'test' } } },
      { ...moved, id: 'mixed', originalStartTime: { date: '2092-02-25' }, start: { date: '2092-02-28', dateTime: null } },
      { ...moved, id: 'on-end', originalStartTime: { date: '2092-02-26' }, start: { date: '2092-03-04' }, end: { date: '2092-03-05' } },
      { ...moved, id: 'at-start', originalStartTime: { date: '2092-02-27' }, start: { date: '2092-02-27' }, end: { date: '2092-02-28' } },
      { ...moved, id: 'overlap', originalStartTime: { date: '2092-03-01' }, start: { date: '2092-02-27' }, end: { date: '2092-02-29' } },
    ]
    const result = await readAllDayGoogleOccurrences(input, read(parent, { items: rows }))
    expect(result.occurrences.map(row => row.eventId)).toEqual(['overlap'])
  })

  it('shows explicit truncation after two pages, never exposes a cursor or fabricates a cancellation', async () => {
    const get = read(parent, { items: [], nextPageToken: 'one' }, { items: [], nextPageToken: 'two' })
    await expect(readAllDayGoogleOccurrences(input, get)).resolves.toEqual({ occurrences: [], complete: false })
    expect(get).toHaveBeenCalledTimes(3)
  })

  it('fails closed on ambiguous duplicate original dates, foreign series and malformed pagination', async () => {
    for (const pages of [
      [{ items: [moved, { ...moved, id: 'duplicate-original', visibility: 'private' }] }],
      [{ items: [moved, { ...moved, originalStartTime: cancelled.originalStartTime }] }],
      [{ items: [{ ...moved, recurringEventId: 'foreign' }] }],
      [{ items: [], nextPageToken: null }],
      [{ items: [], nextPageToken: 'dup' }, { items: [], nextPageToken: 'dup' }],
    ]) {
      await expect(readAllDayGoogleOccurrences(input, read(parent, ...pages))).rejects.toMatchObject({ reason: 'invalid_provider_page' })
    }
  })
})
