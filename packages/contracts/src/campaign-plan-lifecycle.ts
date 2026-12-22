import { z } from 'zod'
import { campaignPath, campaignRegisterKind } from './campaign-register'

const fixtureId = z.string().regex(/^fixture-[a-z0-9-]{1,60}$/)
const instant = z.iso.datetime({ precision: 3 }).refine(value =>
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value)
const common = { requestId: fixtureId, entryId: fixtureId }

export const campaignPlanLifecyclePath = (mandate: string, campaign: string) =>
  campaignPath(mandate, campaign) + '/plan'

// The local domain helper independently validates the tagged command. Keep the
// client schema aligned with it; invalid callers must fail at either boundary.
export const campaignPlanLifecycleRequest = z.discriminatedUnion('action', [
  z.strictObject({
    ...common, action: z.literal('create'), kind: campaignRegisterKind, title: z.string().trim().min(1).max(160),
    startsAt: instant, endsAt: instant,
  }).refine(value => value.startsAt < value.endsAt),
  z.strictObject({
    ...common, action: z.literal('cancel'), expectedVersion: z.number().int().min(1).max(2_147_483_646),
  }),
])

export const campaignPlanLifecycleResult = z.strictObject({
  status: z.enum(['recorded', 'replayed']),
  action: z.enum(['create', 'cancel']),
  entryId: fixtureId,
  version: z.number().int().min(1).max(2_147_483_647),
}).refine(value => (value.action === 'create') === (value.version === 1))
