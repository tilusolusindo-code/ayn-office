import { describe, expect, it, vi } from 'vitest'
import { discoverGoogleSeries } from '../../apps/api/src/google/series-discovery'

const pin = 'fixture@group.calendar.google.com'
const input = {
  pinnedSecondaryCalendarId: pin, connectionCalendarId: pin, verifiedCalendar: { id: pin, timeZone: 'Asia/Jakarta' },
  fromDate: '2092-02-28', toDateExclusive: '2092-03-04',
}
const list = '/calendar/v3/calendars/' + encodeURIComponent(pin) + '/events'
const timed = {
  id: 'timed-1', status: 'confirmed', recurringEventId: 'timed-series', summary: 'Judul kejadian sintetis',
  start: { dateTime: '2092-02-28T09:00:00+07:00' }, end: { dateTime: '2092-02-28T10:00:00+07:00' },
  originalStartTime: { dateTime: '2092-02-28T09:00:00+07:00' },
}
const allDay = {
  id: 'all-day-1', status: 'confirmed', recurringEventId: 'day-series', summary: 'Agenda seharian sintetis',
  start: { date: '2092-02-29' }, end: { date: '2092-03-02' }, originalStartTime: { date: '2092-02-29' },
}
const master = (sample: typeof timed | typeof allDay, fields: Record<string, unknown> = {}) => ({
  id: sample.recurringEventId, summary: 'Seri ' + sample.recurringEventId, status: 'confirmed', recurrence: ['RRULE:FREQ=DAILY'],
  start: sample.start, end: sample.end, ...fields,
})
const read = (...payloads: unknown[]) => vi.fn<(url: URL) => Promise<unknown>>(async () => payloads.shift())

describe('verified Google recurring series discovery', () => {
  it('expands only the pinned calendar without modifying it and deduplicates authorized timed/date series across pages', async () => {
    const get = read({ items: [timed, allDay], nextPageToken: 'opaque/p?token' }, { items: [{
      ...timed, id: 'timed-2', start: { dateTime: '2092-03-01T08:00:00+07:00' }, end: { dateTime: '2092-03-01T09:00:00+07:00' },
      originalStartTime: { dateTime: '2092-02-29T09:00:00+07:00' },
    }] }, master(timed), master(allDay))
    expect(await discoverGoogleSeries(input, get)).toEqual({ complete: true, series: [
      { seriesId: 'timed-series', title: 'Seri timed-series', shape: 'timed' },
      { seriesId: 'day-series', title: 'Seri day-series', shape: 'all_day' },
    ] })
    const urls = get.mock.calls.map(([url]) => url)
    expect(urls.map(url => url.origin)).toEqual(Array(4).fill('https://www.googleapis.com'))
    expect(urls.map(url => url.pathname)).toEqual([list, list, list + '/timed-series', list + '/day-series'])
    expect(urls[1]?.searchParams.get('pageToken')).toBe('opaque/p?token')
    expect(Object.fromEntries([...urls[0]!.searchParams].filter(([k]) => k !== 'fields'))).toEqual({
      timeMin: '2092-02-28T00:00:00+07:00', timeMax: '2092-03-04T00:00:00+07:00', timeZone: 'Asia/Jakarta',
      singleEvents: 'true', showDeleted: 'false', showHiddenInvitations: 'false', orderBy: 'startTime', maxResults: '40',
    })
    expect(urls.every(url => !/attendees|description|location/u.test(url.searchParams.get('fields') ?? ''))).toBe(true)
  })

  it('rejects mismatched, unverified or non-WIB calendar metadata and malformed windows before reading', async () => {
    const get = read()
    await expect(discoverGoogleSeries({ ...input, connectionCalendarId: 'primary' }, get)).rejects.toMatchObject({ reason: 'calendar_not_pinned' })
    await expect(discoverGoogleSeries({ ...input, verifiedCalendar: { ...input.verifiedCalendar, timeZone: null } }, get)).rejects.toMatchObject({ reason: 'calendar_timezone_unsupported' })
    for (const values of [{ fromDate: '2091-02-29' }, { fromDate: '2092-02-28T00:00:00Z' }, { toDateExclusive: '2092-04-04' }]) {
      await expect(discoverGoogleSeries({ ...input, ...values }, get)).rejects.toMatchObject({ reason: 'invalid_window' })
    }
    expect(get).not.toHaveBeenCalled()
  })

  it('never presents an eligible-looking exception whose master is private, managed, missing, not recurring or different shape', async () => {
    for (const value of [
      master(timed, { visibility: 'private' }), master(timed, { id: 'wrong' }),
      master(timed, { extendedProperties: { private: { aynLink: 'managed' } } }),
      undefined, master(timed, { recurrence: [] }), master(allDay, { id: timed.recurringEventId }),
    ]) {
      const get = read({ items: [timed] }, value)
      await expect(discoverGoogleSeries(input, get)).resolves.toEqual({ series: [], complete: true })
      expect(get).toHaveBeenCalledTimes(2)
    }
  })

  it('omits one-offs, cancellations, private/managed occurrences and those ending at the opening date', async () => {
    const get = read({ items: [
      { id: 'one', status: 'confirmed' }, { ...timed, recurrence: undefined, id: 'cancelled', status: 'cancelled' },
      { ...timed, id: 'private', visibility: 'private' },
      { ...timed, id: 'managed', extendedProperties: { private: { aynFingerprint: 'source' } } },
      { ...allDay, id: 'outside', start: { date: '2092-02-27' }, end: { date: '2092-02-28' } },
    ] })
    await expect(discoverGoogleSeries(input, get)).resolves.toEqual({ series: [], complete: true })
    expect(get).toHaveBeenCalledTimes(1)
  })

  it('rejects contradictory shapes, duplicate provider instances and repeating or invalid page tokens', async () => {
    for (const responses of [
      [{ items: [timed, { ...allDay, recurringEventId: timed.recurringEventId }] }],
      [{ items: [{ ...timed, end: allDay.end }] }],
      [{ items: [timed, timed] }],
      [{ items: [timed, { ...timed, id: 'duplicate-date' }] }],
      [{ items: [], nextPageToken: null }],
      [{ items: [], nextPageToken: 'repeated' }, { items: [], nextPageToken: 'repeated' }],
    ]) await expect(discoverGoogleSeries(input, read(...responses))).rejects.toMatchObject({ reason: 'invalid_provider_page' })
  })

  it('returns explicit partial coverage after two pages or eight distinct parents, with no paging state in the response', async () => {
    const getPages = read({ items: [], nextPageToken: 'first' }, { items: [], nextPageToken: 'second' })
    expect(await discoverGoogleSeries(input, getPages)).toEqual({ series: [], complete: false })
    expect(getPages).toHaveBeenCalledTimes(2)
    const items = Array.from({ length: 9 }, (_, i) => ({ ...timed, id: 'instance' + i, recurringEventId: 'series' + i }))
    const getSeries = read({ items }, ...items.slice(0, 8).map(item => master(item)))
    const result = await discoverGoogleSeries(input, getSeries)
    expect(result.series).toHaveLength(8)
    expect(result.complete).toBe(false)
    expect(getSeries).toHaveBeenCalledTimes(9)
  })
})
