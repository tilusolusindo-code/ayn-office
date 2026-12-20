import { z } from 'zod'
import { campaignPath, campaignRegisterKind } from './campaign-register'

const fixtureId = z.string().regex(/^fixture-[a-z0-9-]{1,60}$/)
const instant = z.iso.datetime({ precision: 3 }).refine(value =>
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value)
const version = z.number().int().min(1).max(2_147_483_647)
const day = z.iso.date()
const count = z.number().int().min(0)
const state = z.enum(['open', 'completed', 'cancelled', 'inconsistent'])
const provenance = z.enum(['register_plan', 'completion_log', 'seeded_register', 'inconsistent'])

export const campaignCompletionPath = (mandate: string, campaign: string) =>
  campaignPath(mandate, campaign) + '/completion'
export const campaignReconciliationPath = (mandate: string, campaign: string) =>
  campaignPath(mandate, campaign) + '/reconciliation'

export const campaignCompletionRequest = z.strictObject({
  entryId: fixtureId,
  requestId: fixtureId,
  expectedVersion: version.max(2_147_483_646),
  occurredAt: instant,
  nonPersonalEvidenceRef: fixtureId.nullable(),
})
export const campaignCompletionResult = z.strictObject({
  status: z.enum(['recorded', 'replayed']),
  entryId: fixtureId,
  version,
  occurredAt: instant,
  recordedAt: instant,
  nonPersonalEvidenceRef: fixtureId.nullable(),
})

export const campaignReconciliationQuery = z.strictObject({
  from: day,
  toExclusive: day,
  kind: campaignRegisterKind.optional(),
  entryId: fixtureId.optional(),
}).refine(({ from, toExclusive }) => {
  const days = (Date.parse(toExclusive) - Date.parse(from)) / 86_400_000
  return days >= 1 && days <= 92
})

export const campaignReconciliationResult = z.strictObject({
  status: z.literal('ok'),
  synthetic: z.literal(true),
  timezone: z.literal('Asia/Jakarta'),
  basis: z.literal('planned_start'),
  coverage: z.enum(['partial', 'fixture_cohort']),
  from: day,
  toExclusive: day,
  counts: z.strictObject({
    scheduled: count, open: count, completed: count, cancelled: count, inconsistent: count,
  }).refine(value => value.scheduled === value.open + value.completed + value.cancelled + value.inconsistent),
  source: z.strictObject({
    entryId: fixtureId,
    state,
    provenance,
    plannedAt: instant,
    actualAt: instant.nullable(),
  }).refine(value => (value.state === 'completed') === (value.actualAt !== null)).nullable(),
}).refine(value => (value.coverage === 'partial') === (value.counts.inconsistent > 0))
