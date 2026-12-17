import { googleCalendarInstant, googleImportCandidate } from '@ayn/contracts'
import { opaqueToken } from '../access/repository'
import { googleClient, GoogleProviderError, GoogleSyncCursorExpired } from './client'
import type { GoogleEventChange, GoogleSettings } from './client'
import { googleTokenVault } from './crypto'
import type { googleImportRepository, StagedChange } from './import-repository'


function stage(items: GoogleEventChange[], now: number) {
  const changes = new Map<string, StagedChange>()
  const format = (value?: string) => {
    const instant = googleCalendarInstant.safeParse(value)
    if (!instant.success) return null
    const time = Date.parse(instant.data)
    return Number.isFinite(time) ? new Date(time).toISOString() : null
  }

  for (const item of items) {
    const id = item.id!
    // A cancellation or a change to private/unsupported data also removes any cached preview.
    changes.set(id, { id })
    if (item.status !== 'confirmed' || (item.visibility && !['default', 'public'].includes(item.visibility))
      || (item.eventType && item.eventType !== 'default') || item.recurrence?.length || item.recurringEventId
      || item.extendedProperties?.private?.aynLink) continue

    const parsed = googleImportCandidate.safeParse({
      id, etag: item.etag, title: typeof item.summary === 'string' ? item.summary.trim() : null,
      startsAt: format(item.start?.dateTime), endsAt: format(item.end?.dateTime),
    })
    if (!parsed.success) continue
    const start = Date.parse(parsed.data.startsAt)
    const end = Date.parse(parsed.data.endsAt)
    if (end > start && end > now) changes.set(id, { id, etag: parsed.data.etag, title: parsed.data.title, start, end })
  }
  return [...changes.values()]
}

export async function pullGoogleCalendar(
  repository: ReturnType<typeof googleImportRepository>, settings: GoogleSettings,
  request: typeof fetch, identity: { subject: string; workspace: string },
) {
  const lease = opaqueToken()
  const cursor = await repository.claim(lease)
  if (!cursor) {
    const wait = await repository.wait()
    return wait ? { status: 'limited', seconds: Math.max(1, wait.seconds) } as const : { status: 'hidden' } as const
  }

  try {
    const vault = await googleTokenVault(settings.tokenKey)
    const refresh = await vault.open(cursor.refresh_sealed, ['google-refresh', identity.subject, identity.workspace])
    const page = await googleClient(settings, request).changes(refresh, cursor.calendar_id, cursor)
    if (!await repository.stage(lease, cursor.epoch, stage(page.items, Date.now()), page.nextPage, page.nextSync)) {
      return { status: 'hidden' } as const
    }
    return { status: page.nextPage ? 'more' : 'current' } as const
  } catch (error) {
    if (error instanceof GoogleSyncCursorExpired) {
      return { status: await repository.reset(lease) ? 'reset' : 'hidden' } as const
    }
    const delay = error instanceof GoogleProviderError && error.reason === 'rate_limited' ? error.retryAfter : 60
    if (error instanceof GoogleProviderError && error.reason === 'rate_limited') await repository.applyCooldown(lease, delay)
    await repository.release(lease, delay)
    throw error
  }
}
