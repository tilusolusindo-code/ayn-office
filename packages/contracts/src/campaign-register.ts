import { z } from 'zod'
import { agendaId, workspaceId } from './agenda'
import { delegationId } from './delegation'
import { teamRole, teamTaskId } from './team'

const fixtureId = z.string().regex(/^fixture-[a-z0-9-]{1,60}$/)
const instant = z.iso.datetime({ precision: 3 }).refine(value =>
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value)
const civilDay = z.iso.date()
const version = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
const action = z.literal('read_register')

export const campaignRegisterStatus = z.enum(['planned', 'completed', 'cancelled'])
export const campaignRegisterKind = z.enum(['activity', 'visit'])

export const campaignPath = (mandate: string, campaign: string) =>
  '/api/v1/campaigns/' + encodeURIComponent(mandate) + '/' + encodeURIComponent(campaign)
export const campaignRegisterPath = (mandate: string, campaign: string) => campaignPath(mandate, campaign) + '/register'
export const campaignEffectiveMandatePath = (mandate: string, campaign: string) => campaignPath(mandate, campaign) + '/mandate'

export const campaignRegisterQuery = z.strictObject({
  from: civilDay,
  toExclusive: civilDay,
  kind: campaignRegisterKind.optional(),
  status: campaignRegisterStatus.optional(),
  afterAt: instant.optional(),
  afterId: fixtureId.optional(),
}).refine(input => {
  const days = (Date.parse(input.toExclusive) - Date.parse(input.from)) / 86_400_000
  return days >= 1 && days <= 92 && (input.afterAt === undefined) === (input.afterId === undefined)
})

const registerLink = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('agenda'), id: agendaId }),
  z.strictObject({ kind: z.literal('task'), id: teamTaskId }),
  z.strictObject({ kind: z.literal('fixture_location'), id: fixtureId }),
])

const planned = z.strictObject({ startsAt: instant, endsAt: instant })
  .refine(value => value.startsAt < value.endsAt)
const actual = z.strictObject({ occurredAt: instant, nonPersonalEvidenceRef: fixtureId.nullable() })

export const campaignRegisterEntry = z.strictObject({
  id: fixtureId,
  kind: campaignRegisterKind,
  status: campaignRegisterStatus,
  title: z.string().trim().min(1).max(160),
  planned,
  actual: actual.nullable(),
  links: z.array(registerLink).max(3).refine(links => new Set(links.map(link => link.kind)).size === links.length),
  version,
}).refine(entry => (entry.status === 'completed') === (entry.actual !== null))

export const campaignRegisterPageLimit = 20
export const campaignRegisterPage = z.strictObject({
  synthetic: z.literal(true),
  campaignId: fixtureId,
  timezone: z.literal('Asia/Jakarta'),
  entries: z.array(campaignRegisterEntry).max(campaignRegisterPageLimit).refine(entries =>
    new Set(entries.map(entry => entry.id)).size === entries.length),
  next: z.strictObject({ afterAt: instant, afterId: fixtureId }).nullable(),
})

export const campaignEffectiveMandate = z.strictObject({
  synthetic: z.literal(true),
  campaignId: fixtureId,
  mandateId: delegationId,
  workspaceId,
  eventId: delegationId.nullable(),
  divisionId: delegationId.nullable(),
  role: teamRole,
  asOf: instant,
  expiresAt: instant,
  allowedActions: z.tuple([action]),
}).refine(value => value.asOf < value.expiresAt && (value.divisionId === null || value.eventId !== null))

export type CampaignRegisterQuery = z.infer<typeof campaignRegisterQuery>
export type CampaignRegisterEntry = z.infer<typeof campaignRegisterEntry>
export type CampaignRegisterPage = z.infer<typeof campaignRegisterPage>
export type CampaignEffectiveMandate = z.infer<typeof campaignEffectiveMandate>
