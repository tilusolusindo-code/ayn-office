import { googleCalendarInstant } from '@ayn/contracts'
import { hashToken } from '../access/repository'
import type { GoogleEvent } from './client'

export function agendaFingerprint(event: GoogleEvent) {
  return hashToken(JSON.stringify([
    event.summary,
    Date.parse(event.start?.dateTime ?? ''),
    Date.parse(event.end?.dateTime ?? ''),
  ]))
}

export function supportedAgendaShape(event: GoogleEvent) {
  return (!event.visibility || ['default', 'public'].includes(event.visibility))
    && (!event.eventType || event.eventType === 'default')
    && !event.recurrence?.length && !event.recurringEventId
}

// All-day or ambiguous provider shapes must never be treated as managed timed events.
export function isTimedAgendaShape(event: GoogleEvent) {
  const start = event.start?.dateTime
  const end = event.end?.dateTime
  return event.start?.date === undefined && event.end?.date === undefined
    && googleCalendarInstant.safeParse(start).success && googleCalendarInstant.safeParse(end).success
    && Date.parse(start!) < Date.parse(end!)
}
