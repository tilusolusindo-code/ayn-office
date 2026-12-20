import { googleCalendarId, googleCalendarInstant } from '@ayn/contracts'
import { z } from 'zod'
import { validGoogleCalendarPin } from './calendar-pin'

const timezone = 'Asia/Jakarta'
const dateSchema = z.iso.date()
const pageSize = 40
const maxPages = 2
const maxParents = 8
const day = 86_400_000
type ObjectRecord = Record<string, unknown>
type Shape = 'timed' | 'all_day'
type Series = { seriesId: string; title: string; shape: Shape }
type Lookup = {
  pinnedSecondaryCalendarId: string
  connectionCalendarId: string
  /** Must be the owned-calendar metadata returned by the authorized getOwned lookup. */
  verifiedCalendar: { id: string; timeZone: string | null }
  fromDate: string
  toDateExclusive: string
}
export class SeriesDiscoveryError extends Error {
  constructor(readonly reason: 'calendar_not_pinned' | 'calendar_timezone_unsupported' | 'invalid_window' | 'invalid_provider_page') {
    super(reason)
    this.name = 'SeriesDiscoveryError'
  }
}
function object(value: unknown): ObjectRecord | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as ObjectRecord : undefined
}
function civil(value: unknown) {
  const result = dateSchema.safeParse(value)
  // Match the all-day occurrence reader's contemporary WIB (+07:00) horizon.
  return result.success && result.data >= '1970-01-01' ? result.data : undefined
}
function instant(value: unknown) {
  if (typeof value !== 'string' || !googleCalendarInstant.safeParse(value).success || /\.\d{4}/u.test(value)) return undefined
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : undefined
}
function boundary(value: unknown) {
  const raw = object(value)
  if (!raw || Object.hasOwn(raw, 'date') === Object.hasOwn(raw, 'dateTime')) return undefined
  if (Object.hasOwn(raw, 'date')) {
    const date = civil(raw.date)
    return date && (raw.timeZone === undefined || raw.timeZone === timezone)
      ? { shape: 'all_day' as const, ms: Date.parse(date + 'T00:00:00+07:00') } : undefined
  }
  const ms = instant(raw.dateTime)
  return ms === undefined ? undefined : { shape: 'timed' as const, ms }
}
function eligible(item: ObjectRecord) {
  const properties = object(item.extendedProperties)
  const own = object(properties?.private)
  return item.status === 'confirmed'
    && (item.visibility === undefined || item.visibility === 'default' || item.visibility === 'public')
    && (item.eventType === undefined || item.eventType === 'default')
    && (item.extendedProperties === undefined || Boolean(properties))
    && (properties?.private === undefined || Boolean(own))
    && !Object.hasOwn(own ?? {}, 'aynLink')
    && !Object.hasOwn(own ?? {}, 'aynFingerprint')
}

/**
 * Discover series with eligible occurrences and verify their exact masters before disclosure.
 * The label is the verified master title, or the earliest eligible occurrence's title. Google,
 * not AYN, expands the recurrence. Omission is never a cancellation.
 */
export async function discoverGoogleSeries(input: Lookup, readAuthorizedJsonGet: (url: URL) => Promise<unknown>) {
  const { pinnedSecondaryCalendarId: pin, connectionCalendarId, verifiedCalendar } = input
  if (!validGoogleCalendarPin(pin) || connectionCalendarId !== pin || verifiedCalendar.id !== pin) {
    throw new SeriesDiscoveryError('calendar_not_pinned')
  }
  if (verifiedCalendar.timeZone !== timezone) throw new SeriesDiscoveryError('calendar_timezone_unsupported')
  const from = civil(input.fromDate), to = civil(input.toDateExclusive)
  if (!from || !to || from >= to || Date.parse(to) - Date.parse(from) > day * 32) throw new SeriesDiscoveryError('invalid_window')
  const timeMin = from + 'T00:00:00+07:00', timeMax = to + 'T00:00:00+07:00'
  const min = Date.parse(timeMin), max = Date.parse(timeMax)

  const selections = new Map<string, { series: Series; start: number; eventId: string }>()
  const shapes = new Map<string, Shape>()
  const instanceIds = new Set<string>(), originalStarts = new Set<string>(), cursors = new Set<string>()
  const base = 'https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(pin) + '/events'
  const result = async (complete: boolean) => {
    const series: Series[] = []
    const candidates = [...selections.values()].sort((a, b) => a.start - b.start || (a.eventId < b.eventId ? -1 : 1))
    for (const { series: candidate } of candidates.slice(0, maxParents)) {
      const url = new URL(base + '/' + encodeURIComponent(candidate.seriesId))
      url.searchParams.set('fields', 'id,summary,recurrence,status,visibility,eventType,start(date,dateTime,timeZone),end(date,dateTime,timeZone),extendedProperties(private(aynLink,aynFingerprint))')
      const parent = object(await readAuthorizedJsonGet(url))
      const start = boundary(parent?.start), end = boundary(parent?.end)
      if (!parent || parent.id !== candidate.seriesId || !eligible(parent)
        || !start || !end || start.shape !== candidate.shape || end.shape !== candidate.shape || start.ms >= end.ms
        || !Array.isArray(parent.recurrence) || !parent.recurrence.length
        || parent.recurrence.some(line => typeof line !== 'string' || !line.trim())) continue
      const title = typeof parent.summary === 'string' ? parent.summary.trim() : ''
      series.push(!title || title.length > 160 || /[\p{Cc}\p{Cs}]/u.test(title) ? candidate : { ...candidate, title })
    }
    return { series, complete: complete && candidates.length <= maxParents }
  }
  let cursor: string | undefined
  for (let page = 0; page < maxPages; page++) {
    const url = new URL(base)
    url.search = new URLSearchParams({
      timeMin, timeMax, timeZone: timezone, singleEvents: 'true', showDeleted: 'false',
      showHiddenInvitations: 'false', orderBy: 'startTime', maxResults: String(pageSize),
      fields: 'items(id,recurringEventId,summary,status,visibility,eventType,start(date,dateTime,timeZone),end(date,dateTime,timeZone),originalStartTime(date,dateTime,timeZone),extendedProperties(private(aynLink,aynFingerprint))),nextPageToken',
      ...(cursor ? { pageToken: cursor } : {}),
    }).toString()
    const payload = object(await readAuthorizedJsonGet(url))
    if (!payload || !Array.isArray(payload.items) || payload.items.length > pageSize) {
      throw new SeriesDiscoveryError('invalid_provider_page')
    }
    for (const raw of payload.items) {
      const item = object(raw)
      const id = googleCalendarId.safeParse(item?.id)
      if (!item || !id.success || instanceIds.has(id.data)) throw new SeriesDiscoveryError('invalid_provider_page')
      instanceIds.add(id.data)
      if (!Object.hasOwn(item, 'recurringEventId') || !eligible(item)) continue
      const seriesId = googleCalendarId.safeParse(item.recurringEventId)
      const start = boundary(item.start), end = boundary(item.end), original = boundary(item.originalStartTime)
      if (!seriesId.success || seriesId.data === id.data || !start || !end || !original
        || start.shape !== end.shape || start.shape !== original.shape || start.ms >= end.ms) {
        throw new SeriesDiscoveryError('invalid_provider_page')
      }
      const shape = shapes.get(seriesId.data)
      const key = JSON.stringify([seriesId.data, original.ms])
      if ((shape && shape !== start.shape) || originalStarts.has(key)) throw new SeriesDiscoveryError('invalid_provider_page')
      shapes.set(seriesId.data, start.shape)
      originalStarts.add(key)
      const title = typeof item.summary === 'string' ? item.summary.trim() : ''
      if (start.ms >= max || end.ms <= min || !title || title.length > 160 || /[\p{Cc}\p{Cs}]/u.test(title)) continue
      const old = selections.get(seriesId.data)
      if (!old || start.ms < old.start || (start.ms === old.start && id.data < old.eventId)) {
        selections.set(seriesId.data, { series: { seriesId: seriesId.data, title, shape: start.shape }, start: start.ms, eventId: id.data })
      }
    }
    if (!Object.hasOwn(payload, 'nextPageToken')) return result(true)
    const next = payload.nextPageToken
    if (typeof next !== 'string' || !next.trim() || next.length > 4096 || /[\p{Cc}\p{Cs}]/u.test(next) || cursors.has(next)) {
      throw new SeriesDiscoveryError('invalid_provider_page')
    }
    cursors.add(next)
    cursor = next
  }
  return result(false)
}
