import { z } from 'zod'

export const API_V1 = '/api/v1'
export const HEALTH_PATH = `${API_V1}/health` as const

export const healthResponse = z.object({
  status: z.literal('ok'),
  appName: z.string().min(1).max(80),
})

export type HealthResponse = z.infer<typeof healthResponse>

export type ApiError = {
  error: { code: 'not_found' | 'unavailable' | 'unauthorized' | 'forbidden' | 'invalid_request' | 'invalid_invitation' | 'conflict' | 'google_reauth' | 'rate_limited' }
}

export const SESSION_PATH = `${API_V1}/auth/session` as const
export const ACCEPT_INVITATION_PATH = `${API_V1}/auth/invitations/accept` as const

export const accessRole = z.enum([
  'owner', 'assistant', 'event_lead', 'division_lead', 'member', 'treasurer', 'administrator',
])

export type AccessRole = z.infer<typeof accessRole>

export const invitationClaim = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) })

export const sessionResponse = z.object({
  email: z.email(),
  mandates: z.array(z.object({
    id: z.string(),
    workspaceId: z.string(),
    workspaceName: z.string(),
    eventId: z.string().nullable(),
    eventName: z.string().nullable(),
    divisionId: z.string().nullable(),
    divisionName: z.string().nullable(),
    role: accessRole,
    expiresAt: z.iso.datetime(),
  })),
})

export * from './agenda'
export * from './agenda-analytics'
export * from './executive-snapshot'
export * from './campaign-register'

export * from './google-calendar'

export * from './delegation'

export * from './access-notifications'

export * from './team'

export * from './approvals'

export * from './pora'
export * from './pora-committee'
export * from './pora-gis'
export * from './finance'
export * from './secretariat'
export * from './archive'

export * from './cms'
export * from './public-snapshot'
export * from './commerce-demo'
export * from './push-demo'
export * from './campaign-operations'
export * from './annual-executive-report'
export * from './campaign-plan-lifecycle'
export * from './executive-briefing'
export * from './campaign-pora-location'
export * from './campaign-entry-links'
export * from './versioned-gis-fixture'
export * from './geographic-replay-operator'
export * from './annual-executive-artifact'
export * from './v33-capabilities'
export * from './annual-agenda-runtime'
export * from './catalog-gis'
export * from './campaign-runtime'
export * from './annual-cash'
export * from './campaign-runtime-source-links'
export * from './campaign-reconciliation-runtime'
export * from './annual-agenda-download'
export * from './annual-agenda-comparison'
export * from './campaign-runtime-supersession'

export * from './annual-pora-coverage'

export * from './catalog-observation'
export * from './native-snapshot-readiness'

export * from './campaign-area-coverage'

export * from './campaign-runtime-pora-context'

export * from './campaign-runtime-catalog-binding'
