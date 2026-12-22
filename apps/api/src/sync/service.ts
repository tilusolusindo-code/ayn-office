import { opaqueToken } from '../access/repository'
import type { WorkerBindings } from '../env'
import { GoogleEventConflict, GoogleProviderError, googleClient, googleRequestTimeoutMs, googleSettings } from '../google/client'
import type { GoogleEvent, GoogleSettings } from '../google/client'
import { agendaFingerprint, isTimedAgendaShape, supportedAgendaShape } from '../google/agenda-fingerprint'
import { googleTokenVault } from '../google/crypto'
import { agendaSyncJobs } from './repository'
import type { SyncJob } from './repository'

// SQL clocks are second-granular. Leave one extra second beyond the request budget.
const minimumMutationLeaseSeconds = Math.ceil(googleRequestTimeoutMs / 1000) + 1

const noMeet = { meet: 'none' as const, url: null }
const hasParticipants = (event: GoogleEvent) => Boolean(event.attendees?.length) || event.attendeesOmitted === true

function meeting(event: GoogleEvent, requested: boolean) {
  if (!requested) return noMeet
  const url = event.hangoutLink ?? event.conferenceData?.entryPoints?.find((point) => point.entryPointType === 'video')?.uri
  if (typeof url === 'string' && /^https:\/\/meet\.google\.com\/[a-z0-9-]+(?:\?[^\s]*)?$/i.test(url)) {
    return { meet: 'ready' as const, url }
  }
  const failed = event.conferenceData?.createRequest?.status?.statusCode === 'failure'
  return { meet: failed ? 'failed' as const : 'pending' as const, url: null }
}

async function push(
  job: SyncJob, settings: GoogleSettings, client: ReturnType<typeof googleClient>, isCurrent: () => Promise<boolean>,
) {
  const vault = await googleTokenVault(settings.tokenKey)
  const refresh = await vault.open(job.refresh_sealed, ['google-refresh', job.subject, job.workspace_id])
  const calendar = await client.events(refresh, job.calendar_id)
  const remote = await calendar.get(job.remote_id)

  let remoteFingerprint: string | undefined
  if (remote && remote.status !== 'cancelled') {
    const marker = remote.extendedProperties?.private
    remoteFingerprint = await agendaFingerprint(remote)
    if (remote.id !== job.remote_id || !remote.etag || marker?.aynLink !== job.remote_id
      || !supportedAgendaShape(remote) || !isTimedAgendaShape(remote)
      || (marker.aynFingerprint !== remoteFingerprint && job.accepted_fingerprint !== remoteFingerprint)) {
      throw new GoogleEventConflict()
    }

    if (job.status === 'cancelled') {
      if (hasParticipants(remote)) throw new GoogleEventConflict()
      if (!await isCurrent()) return null
      await calendar.remove(job.remote_id, remote.etag)
      return { ...noMeet, clearAccepted: true }
    }
  } else if (job.status === 'cancelled') {
    return { ...noMeet, clearAccepted: true }
  } else if (remote?.status === 'cancelled' || job.applied_version > 0) {
    throw new GoogleEventConflict()
  }

  const desired: GoogleEvent = {
    summary: job.title,
    start: { dateTime: new Date(job.starts_at).toISOString() },
    end: { dateTime: new Date(job.ends_at).toISOString() },
  }
  const desiredFingerprint = await agendaFingerprint(desired)
  const marker = remote?.extendedProperties?.private
  if (remote && remoteFingerprint === desiredFingerprint) {
    return { ...meeting(remote, Boolean(job.request_meet)), clearAccepted: marker?.aynFingerprint === remoteFingerprint }
  }

  // Timing/title writes can affect attendees even when Google sends no update email.
  if (remote && hasParticipants(remote)) throw new GoogleEventConflict()

  desired.extendedProperties = { private: {
    ...marker,
    aynLink: job.remote_id,
    aynVersion: String(job.version),
    aynFingerprint: desiredFingerprint,
  } }
  if (job.request_meet && !remote) {
    desired.conferenceData = { createRequest: {
      requestId: job.remote_id,
      conferenceSolutionKey: { type: 'hangoutsMeet' },
    } }
  }
  if (!await isCurrent()) return null
  const written = remote
    ? await calendar.patch(job.remote_id, desired, remote.etag!)
    : await calendar.insert({ id: job.remote_id, ...desired })
  if (!written) throw new GoogleProviderError('unavailable')
  return { ...meeting(written, Boolean(job.request_meet)), clearAccepted: true }
}

async function processAgendaSync(
  jobs: ReturnType<typeof agendaSyncJobs>, settings: GoogleSettings, client: ReturnType<typeof googleClient>,
  target?: { workspace: string; agenda: string; subject: string },
) {
  const lease = opaqueToken()
  const claimed = await jobs.claim(lease, target)
  if (!claimed) return 'idle'
  const remote = claimed.remote_id
  const job = await jobs.load(remote, lease)
  if (!job) {
    await jobs.release(remote, lease)
    return 'processed'
  }

  // Old queued jobs may reference a pre-pin calendar. Block the version without opening its token or retrying.
  if (settings.allowedCalendarId !== undefined && settings.allowedCalendarId !== job.calendar_id) {
    await jobs.release(remote, lease, { error: 'remote_conflict', blockedVersion: job.version })
    return 'processed'
  }

  try {
    const result = await push(job, settings, client, async () => {
      const current = await jobs.load(remote, lease, minimumMutationLeaseSeconds)
      return current?.version === job.version
    })
    if (result) await jobs.finish(job, lease, result)
    else await jobs.release(remote, lease)
  } catch (error) {
    if (error instanceof GoogleProviderError && error.reason === 'rate_limited') {
      await jobs.cooldown(job, error.retryAfter)
      await jobs.release(remote, lease, { error: 'temporary', blockedVersion: null })
      return 'throttled'
    }
    const code = error instanceof GoogleEventConflict ? 'remote_conflict'
      : error instanceof GoogleProviderError && error.reason === 'reauthentication' ? 'google_reauth' : 'temporary'
    await jobs.release(remote, lease, { error: code, blockedVersion: code === 'temporary' ? null : job.version })
  }
  return 'processed'
}

export function runAgendaSync(
  jobs: ReturnType<typeof agendaSyncJobs>, settings: GoogleSettings, request: typeof fetch,
  target?: { workspace: string; agenda: string; subject: string },
) {
  return processAgendaSync(jobs, settings, googleClient(settings, request), target)
}

export async function runAgendaSyncBatch(
  jobs: ReturnType<typeof agendaSyncJobs>, settings: GoogleSettings, request: typeof fetch,
) {
  // Tokens are reused only within this bounded invocation and never persisted.
  const client = googleClient(settings, request)
  for (let processed = 0; processed < 4; processed += 1) {
    if (await processAgendaSync(jobs, settings, client) !== 'processed') break
  }
}

export async function runScheduledAgendaSync(env: WorkerBindings, request: typeof fetch = fetch) {
  if (!env.DB || !env.GOOGLE_REDIRECT_URI) return
  let origin: string
  try {
    origin = new URL(env.GOOGLE_REDIRECT_URI).origin
  } catch {
    return
  }
  const settings = googleSettings(env, origin)
  if (!settings) return
  await runAgendaSyncBatch(agendaSyncJobs(env.DB), settings, request)
}
