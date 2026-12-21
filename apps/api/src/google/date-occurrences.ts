import { googleCalendarId, googleEventEtag } from '@ayn/contracts'
import { z } from 'zod'
import { validGoogleCalendarPin } from './calendar-pin'

const api = 'https://www.googleapis.com/calendar/v3/calendars/'
const timezone = 'Asia/Jakarta'
const day = 86_400_000
const pageSize = 40
const maxPages = 2
const dateSchema = z.iso.date()

type ProviderRecord = Record<string, unknown>
type VerifiedCalendar = { id: string; timeZone: string | null }
type QueryWindow = {
  pinnedSecondaryCalendarId: string
  connectionCalendarId: string
  // Only supply the owned calendar returned by getOwned for this exact grant, never HTTP body data.
  verifiedCalendar: VerifiedCalendar
  seriesId: string
  fromDate: string
  toDateExclusive: string
}
type Identity = { key: string; eventId: string; originalStartDate: string }
export type GoogleDateOccurrence = Identity & (
  | { status: 'confirmed'; etag: string; title: string; startDate: string; endDateExclusive: string }
  | { status: 'cancelled' }
)
export class DateOccurrenceError extends Error {
  constructor(readonly reason: 'invalid_window' | 'calendar_not_pinned' | 'calendar_timezone_unsupported' | 'series_not_available' | 'invalid_provider_page') {
    super(reason)
    this.name = 'DateOccurrenceError'
  }
}

function object(value: unknown): ProviderRecord | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as ProviderRecord : undefined
}
function civilDate(value: unknown) {
  const parsed = dateSchema.safeParse(value)
  // App contract uses contemporary WIB (+07:00); do not reinterpret historical offsets.
  return parsed.success && parsed.data >= '1970-01-01' ? parsed.data : undefined
}
function dateOnly(value: unknown) {
  const raw = object(value)
  return raw && !Object.hasOwn(raw, 'dateTime') && (!Object.hasOwn(raw, 'timeZone') || raw.timeZone === timezone)
    ? civilDate(raw.date) : undefined
}
function eligible(item: ProviderRecord) {
  const properties = object(item.extendedProperties)
  const internal = object(properties?.private)
  return (item.visibility === undefined || item.visibility === 'default' || item.visibility === 'public')
    && (item.eventType === undefined || item.eventType === 'default')
    && (item.extendedProperties === undefined || Boolean(properties))
    && (properties?.private === undefined || Boolean(internal))
    && !Object.hasOwn(internal ?? {}, 'aynLink')
    && !Object.hasOwn(internal ?? {}, 'aynFingerprint')
}

/**
 * Candidate reader only: the injected callback performs authorized no-redirect GETs.
 * Google, not AYN, expands recurrence. Never infer deletion from an omitted or truncated row.
 */
export async function readAllDayGoogleOccurrences(input: QueryWindow, readEventJson: (url: URL) => Promise<unknown>) {
  const { pinnedSecondaryCalendarId: pin, connectionCalendarId, verifiedCalendar, seriesId } = input
  if (!validGoogleCalendarPin(pin) || connectionCalendarId !== pin || verifiedCalendar.id !== pin) {
    throw new DateOccurrenceError('calendar_not_pinned')
  }
  if (verifiedCalendar.timeZone !== timezone) throw new DateOccurrenceError('calendar_timezone_unsupported')
  const from = civilDate(input.fromDate), to = civilDate(input.toDateExclusive)
  if (!from || !to || from >= to || Date.parse(to) - Date.parse(from) > 32 * day
    || !googleCalendarId.safeParse(seriesId).success) throw new DateOccurrenceError('invalid_window')

  const address = api + encodeURIComponent(pin) + '/events/' + encodeURIComponent(seriesId)
  const parentUrl = new URL(address)
  const common = 'id,status,visibility,eventType,start(date,dateTime,timeZone),end(date,dateTime,timeZone),extendedProperties(private(aynLink,aynFingerprint))'
  parentUrl.searchParams.set('fields', common + ',recurrence')
  const parent = object(await readEventJson(parentUrl))
  const parentStart = dateOnly(parent?.start), parentEnd = dateOnly(parent?.end)
  if (!parent || parent.id !== seriesId || parent.status !== 'confirmed' || !eligible(parent)
    || !parentStart || !parentEnd || parentStart >= parentEnd
    || !Array.isArray(parent.recurrence) || !parent.recurrence.length
    || parent.recurrence.some(line => typeof line !== 'string' || !line.trim())) {
    throw new DateOccurrenceError('series_not_available')
  }

  const occurrences: GoogleDateOccurrence[] = []
  const identities = new Set<string>(), ids = new Set<string>(), cursors = new Set<string>()
  let cursor: string | undefined
  for (let page = 0; page < maxPages; page++) {
    const url = new URL(address + '/instances')
    url.searchParams.set('fields', 'items(' + common + ',etag,recurringEventId,originalStartTime(date,dateTime,timeZone),summary),nextPageToken')
    url.searchParams.set('timeMin', from + 'T00:00:00+07:00')
    url.searchParams.set('timeMax', to + 'T00:00:00+07:00')
    url.searchParams.set('timeZone', timezone)
    url.searchParams.set('showDeleted', 'true')
    url.searchParams.set('maxResults', String(pageSize))
    if (cursor) url.searchParams.set('pageToken', cursor)
    const payload = object(await readEventJson(url))
    if (!payload || !Array.isArray(payload.items) || payload.items.length > pageSize) {
      throw new DateOccurrenceError('invalid_provider_page')
    }
    for (const value of payload.items) {
      const item = object(value)
      const id = googleCalendarId.safeParse(item?.id)
      if (!item || !id.success || item.recurringEventId !== seriesId || id.data === seriesId || ids.has(id.data)) {
        throw new DateOccurrenceError('invalid_provider_page')
      }
      ids.add(id.data)
      const originalStartDate = dateOnly(item.originalStartTime)
      if (!originalStartDate) continue
      const key = JSON.stringify([pin, seriesId, originalStartDate])
      if (identities.has(key)) throw new DateOccurrenceError('invalid_provider_page')
      identities.add(key)
      if (!eligible(item)) continue
      const identity = { key, eventId: id.data, originalStartDate }
      if (item.status === 'cancelled') {
        if (originalStartDate >= from && originalStartDate < to) occurrences.push({ ...identity, status: 'cancelled' })
        continue
      }
      const startDate = dateOnly(item.start), endDateExclusive = dateOnly(item.end)
      const title = typeof item.summary === 'string' ? item.summary.trim() : ''
      const etag = googleEventEtag.safeParse(item.etag)
      if (item.status !== 'confirmed' || !startDate || !endDateExclusive
        || startDate >= endDateExclusive || startDate >= to || endDateExclusive <= from
        || !etag.success || !title || title.length > 160 || /[\p{Cc}\p{Cs}]/u.test(title)) continue
      occurrences.push({ ...identity, status: 'confirmed', startDate, endDateExclusive, title, etag: etag.data })
    }
    if (!Object.hasOwn(payload, 'nextPageToken')) return { occurrences, complete: true }
    const next = payload.nextPageToken
    if (typeof next !== 'string' || !next.trim() || next.length > 4096 || /[\p{Cc}\p{Cs}]/u.test(next) || cursors.has(next)) {
      throw new DateOccurrenceError('invalid_provider_page')
    }
    cursors.add(next)
    cursor = next
  }
  return { occurrences, complete: false }
}
