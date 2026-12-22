import { z } from 'zod'

export const googleCalendarId = z.string().min(1).max(1024)
  .refine((id) => id !== '.' && id !== '..' && !/[\p{Cc}\p{Cs}]/u.test(id))

export const googleCalendarOption = z.object({
  id: googleCalendarId,
  name: z.string().min(1).max(1024),
  timeZone: z.string().min(1).max(128).nullable(),
})

export const googleCalendarStatus = z.discriminatedUnion('status', [
  z.object({ status: z.enum(['unavailable', 'disconnected', 'connected_elsewhere', 'revoking']) }),
  z.object({
    status: z.literal('connected'),
    email: z.email(),
    calendar: googleCalendarOption.nullable(),
  }),
])

export const googleCalendarList = z.object({
  calendars: z.array(googleCalendarOption),
  next: z.string().min(1).max(2048).nullable(),
})
export const googleOAuthState = z.string().regex(/^[a-f0-9]{64}$/)
export const googleOAuthComplete = z.strictObject({
  state: googleOAuthState,
  code: z.string().min(1).max(4096),
})
export const googleCalendarSelection = z.strictObject({ id: googleCalendarId })
export const googleCalendarPage = z.strictObject({ after: z.string().min(1).max(2048).optional() })

export type GoogleCalendarOption = z.infer<typeof googleCalendarOption>
export const googleCalendarPath = (workspace: string) =>
  `/api/v1/workspaces/${encodeURIComponent(workspace)}/integrations/google`
export const GOOGLE_COMPLETE_PATH = '/api/v1/integrations/google/complete'

export const googleSyncConsent = z.strictObject({ consent: z.literal(true), meet: z.boolean() })
export const googleSyncStatus = z.object({
  state: z.enum(['queued', 'synced', 'retry', 'conflict', 'paused', 'cancelled', 'imported', 'review']),
  meet: z.enum(['none', 'pending', 'ready', 'failed']),
  meetUrl: z.url({ protocol: /^https$/, hostname: /^meet\.google\.com$/ }).nullable(),
  canManage: z.boolean(),
})
export type GoogleSyncStatus = z.infer<typeof googleSyncStatus>

export const googleCalendarInstant = z.iso.datetime({ offset: true })

export const googleEventEtag = z.string().min(1).max(256).refine((value) => !/[\p{Cc}\p{Cs}]/u.test(value))

export const googleImportCandidate = z.object({
  id: googleCalendarId,
  etag: googleEventEtag,
  title: z.string().min(1).max(160),
  startsAt: z.iso.datetime({ precision: 3 }),
  endsAt: z.iso.datetime({ precision: 3 }),
})

export const googleImportCursor = z.object({ start: z.iso.datetime({ precision: 3 }), id: googleCalendarId })
export const googleImportQuery = z.strictObject({
  afterStart: z.iso.datetime({ precision: 3 }).optional(),
  afterId: googleCalendarId.optional(),
  reviewPage: z.literal('1').optional(),
  afterReviewStart: z.iso.datetime({ precision: 3 }).optional(),
  afterReviewId: z.uuid().optional(),
}).refine((input) => (input.afterStart === undefined) === (input.afterId === undefined)
  && (input.afterReviewStart === undefined) === (input.afterReviewId === undefined)
  && (input.afterReviewStart === undefined || input.reviewPage === '1'))

const googleReviewRevision = z.string().min(1).max(270).refine((value) => !/[\p{Cc}\p{Cs}]/u.test(value))
const agendaSnapshot = googleImportCandidate.pick({ title: true, startsAt: true, endsAt: true })

export const googleAgendaReview = z.object({
  agendaId: z.uuid(),
  revision: googleReviewRevision,
  localVersion: z.number().int().positive(),
  local: agendaSnapshot.extend({ status: z.enum(['scheduled', 'cancelled']) }),
  google: agendaSnapshot.nullable(),
})
export const googleAgendaDecision = z.strictObject({
  agendaId: z.uuid(),
  revision: googleReviewRevision,
  localVersion: z.number().int().positive(),
  choice: z.enum(['google', 'local']),
})

export const googleImportPage = z.object({
  entries: z.array(googleImportCandidate),
  next: googleImportCursor.nullable(),
  moreFromGoogle: z.boolean(),
  reviews: z.array(googleAgendaReview),
  nextReview: z.object({ start: z.iso.datetime({ precision: 3 }), id: z.uuid() }).nullable().optional(),
})

export const googleImportSelection = z.strictObject({ id: googleCalendarId, etag: googleEventEtag, consent: z.literal(true) })
export const googleAllDayPreview = z.strictObject({
  title: z.string().min(1).max(160),
  startDate: z.iso.date(),
  endDateExclusive: z.iso.date(),
}).refine(({ startDate, endDateExclusive }) => startDate < endDateExclusive)
export type GoogleAllDayPreview = z.infer<typeof googleAllDayPreview>

export const googlePullResult = z.object({
  status: z.enum(['more', 'current', 'reset']),
  allDayPreview: z.array(googleAllDayPreview).max(40).optional(),
})

export type GoogleImportCandidate = z.infer<typeof googleImportCandidate>
export type GoogleImportQuery = z.infer<typeof googleImportQuery>

export type GoogleAgendaReview = z.infer<typeof googleAgendaReview>
export type GoogleAgendaDecision = z.infer<typeof googleAgendaDecision>
