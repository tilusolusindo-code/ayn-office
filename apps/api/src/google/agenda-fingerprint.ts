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
