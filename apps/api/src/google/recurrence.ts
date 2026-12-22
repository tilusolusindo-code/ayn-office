import { googleCalendarId, googleCalendarInstant, googleEventEtag } from '@ayn/contracts'
import { validGoogleCalendarPin } from './calendar-pin'

const service = 'https://www.googleapis.com/calendar/v3/calendars/'
const day = 86_400_000
const pageSize = 40
const maxPages = 2

type RecordValue = Record<string, unknown>
type WindowRequest = {
  pinnedSecondaryCalendarId: string
  connectionCalendarId: string
  seriesId: string
  from: string
  toExclusive: string
}

type InstanceIdentity = { key: string; eventId: string; originalStartAt: string }
export type TimedOccurrence = InstanceIdentity & (
  | { status: 'confirmed'; etag: string; title: string; startsAt: string; endsAt: string }
  | { status: 'cancelled' }
)

/** Pass an already-authorized, no-redirect GET which returns parsed JSON; no write capability is needed. */
type ReadEventJson = (url: URL) => Promise<unknown>

export class TimedOccurrenceError extends Error {
  constructor(readonly reason: 'invalid_window' | 'calendar_not_pinned' | 'series_not_available' | 'invalid_provider_page') {
    super(reason)
    this.name = 'TimedOccurrenceError'
  }
}

function record(value: unknown): RecordValue | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : undefined
}
function timed(value: unknown) {
  if (!googleCalendarInstant.safeParse(value).success || typeof value !== 'string' || /\.\d{4}/u.test(value)) return undefined
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? { ms, iso: new Date(ms).toISOString() } : undefined
}
function dateTime(value: unknown) {
  const date = record(value)
  // Date-only recurrence is intentionally excluded; mixed shapes also fail closed.
  return date && !Object.hasOwn(date, 'date') ? timed(date.dateTime) : undefined
}
function publishable(item: RecordValue) {
  const ext = record(item.extendedProperties)
  const marker = record(ext?.private)
  return (item.visibility === undefined || item.visibility === 'default' || item.visibility === 'public')
    && (item.eventType === undefined || item.eventType === 'default')
    && (item.extendedProperties === undefined || Boolean(ext))
    && (ext?.private === undefined || Boolean(marker))
    && !Object.hasOwn(marker ?? {}, 'aynLink')
    && !Object.hasOwn(marker ?? {}, 'aynFingerprint')
}
function setFields(url: URL, fields: string) {
  url.searchParams.set('fields', fields)
}

/**
 * Read-only candidate discovery. Caller must prove an active office/session and a selected owned
 * secondary calendar before providing a grant. Do not publish raw results or infer deletions from
 * missing/truncated pages. Google expands the series; this helper never parses RRULE or writes.
 */
export async function readTimedGoogleOccurrences(input: WindowRequest, readEventJson: ReadEventJson) {
  const { pinnedSecondaryCalendarId, connectionCalendarId, seriesId } = input
  if (!validGoogleCalendarPin(pinnedSecondaryCalendarId) || connectionCalendarId !== pinnedSecondaryCalendarId) {
    throw new TimedOccurrenceError('calendar_not_pinned')
  }
  const start = timed(input.from), end = timed(input.toExclusive)
  // Google ignores milliseconds in instance bounds. Require precise whole-second windows.
  if (!start || !end || start.ms % 1000 || end.ms % 1000 || end.ms <= start.ms || end.ms - start.ms > 32 * day
    || !googleCalendarId.safeParse(seriesId).success) {
    throw new TimedOccurrenceError('invalid_window')
  }
  const path = service + encodeURIComponent(pinnedSecondaryCalendarId) + '/events/' + encodeURIComponent(seriesId)
  const parentURL = new URL(path)
  setFields(parentURL, 'id,status,visibility,eventType,recurrence,start(date,dateTime),end(date,dateTime),extendedProperties(private(aynLink,aynFingerprint))')
  const parent = record(await readEventJson(parentURL))
  const parentStart = dateTime(parent?.start), parentEnd = dateTime(parent?.end)
  if (!parent || parent.id !== seriesId || parent.status !== 'confirmed' || !publishable(parent)
    || !parentStart || !parentEnd || parentEnd.ms <= parentStart.ms
    || !Array.isArray(parent.recurrence) || parent.recurrence.length === 0
    || parent.recurrence.some(line => typeof line !== 'string' || !line.trim())) {
    throw new TimedOccurrenceError('series_not_available')
  }

  const occurrences = new Map<string, TimedOccurrence>()
  const observedKeys = new Set<string>(), observedIds = new Set<string>(), observedCursors = new Set<string>()
  let cursor: string | undefined
  for (let page = 0; page < maxPages; page++) {
    const url = new URL(path + '/instances')
    setFields(url, 'items(id,etag,recurringEventId,originalStartTime(date,dateTime),status,visibility,eventType,summary,start(date,dateTime),end(date,dateTime),extendedProperties(private(aynLink,aynFingerprint))),nextPageToken')
    url.searchParams.set('timeMin', start.iso)
    url.searchParams.set('timeMax', end.iso)
    url.searchParams.set('showDeleted', 'true')
    url.searchParams.set('maxResults', String(pageSize))
    if (cursor) url.searchParams.set('pageToken', cursor)
    const response = record(await readEventJson(url))
    if (!response || !Array.isArray(response.items) || response.items.length > pageSize) {
      throw new TimedOccurrenceError('invalid_provider_page')
    }
    for (const raw of response.items) {
      const item = record(raw)
      const id = googleCalendarId.safeParse(item?.id)
      if (!item || !id.success || item.recurringEventId !== seriesId || id.data === seriesId) {
        throw new TimedOccurrenceError('invalid_provider_page')
      }
      if (observedIds.has(id.data)) throw new TimedOccurrenceError('invalid_provider_page')
      observedIds.add(id.data)
      const original = dateTime(item.originalStartTime)
      if (!original) continue
      const key = JSON.stringify([pinnedSecondaryCalendarId, seriesId, original.iso])
      if (observedKeys.has(key)) throw new TimedOccurrenceError('invalid_provider_page')
      observedKeys.add(key)
      if (!publishable(item)) continue
      const identity = { key, eventId: id.data, originalStartAt: original.iso }
      if (item.status === 'cancelled') {
        if (original.ms >= start.ms && original.ms < end.ms) occurrences.set(key, { ...identity, status: 'cancelled' })
        continue
      }
      const currentStart = dateTime(item.start), currentEnd = dateTime(item.end)
      const etag = googleEventEtag.safeParse(item.etag)
      const title = typeof item.summary === 'string' ? item.summary.trim() : ''
      if (item.status !== 'confirmed' || !currentStart || !currentEnd || currentEnd.ms <= currentStart.ms
        || currentStart.ms >= end.ms || currentEnd.ms <= start.ms
        || !etag.success || !title || title.length > 160 || /[\p{Cc}\p{Cs}]/u.test(title)) continue
      occurrences.set(key, { ...identity, status: 'confirmed', etag: etag.data, title, startsAt: currentStart.iso, endsAt: currentEnd.iso })
    }
    if (!Object.hasOwn(response, 'nextPageToken')) return { occurrences: [...occurrences.values()], complete: true }
    const next = response.nextPageToken
    if (typeof next !== 'string' || !next.trim() || next.length > 4096 || /[\p{Cc}\p{Cs}]/u.test(next) || observedCursors.has(next)) {
      throw new TimedOccurrenceError('invalid_provider_page')
    }
    observedCursors.add(next)
    cursor = next
  }
  return { occurrences: [...occurrences.values()], complete: false }
}
