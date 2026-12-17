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
  state: z.enum(['queued', 'synced', 'retry', 'conflict', 'paused', 'cancelled']),
  meet: z.enum(['none', 'pending', 'ready', 'failed']),
  meetUrl: z.url({ protocol: /^https$/, hostname: /^meet\.google\.com$/ }).nullable(),
  canManage: z.boolean(),
})
export type GoogleSyncStatus = z.infer<typeof googleSyncStatus>
