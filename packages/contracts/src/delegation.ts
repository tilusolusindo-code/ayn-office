import { z } from 'zod'

export const delegationId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const delegatedRole = z.enum(['assistant', 'administrator', 'treasurer', 'event_lead', 'division_lead', 'member'])
const scope = z.enum(['workspace', 'event', 'division', 'inherit'])
const expiry = z.iso.datetime({ precision: 3 }).refine((value) => {
  const instant = Date.parse(value)
  return Number.isFinite(instant) && new Date(instant).toISOString() === value
})

export const delegationPath = (mandate: string) => `/api/v1/access/delegation/${encodeURIComponent(mandate)}`

export const delegatedHandoverContinuityPath = (mandate: string, invitation: string, includePredecessor = false) =>
  delegationPath(mandate) + '/invitations/' + encodeURIComponent(invitation) + '/continuity' +
  (includePredecessor ? '?includePredecessor=yes' : '')

export const delegatedHandoverContinuityQuery = z.strictObject({
  includePredecessor: z.literal('yes').optional(),
})

const predecessorEvidence = z.strictObject({
  acceptedAt: expiry.nullable(),
  predecessor: z.strictObject({
    mandateId: delegationId,
    state: z.enum(['active', 'inactive', 'replaced']),
    expiresAt: expiry,
  }).nullable(),
})

export const delegatedHandoverContinuity = z.strictObject({
  invitationId: delegationId,
  state: z.enum(['awaiting_acceptance', 'closed', 'accepted_active', 'accepted_inactive']),
  observedAt: expiry,
  activeUntil: expiry.nullable(),
  transition: predecessorEvidence.optional(),
}).refine(({ state, observedAt, activeUntil, transition }) => {
  if (state === 'accepted_active' ? activeUntil === null || activeUntil <= observedAt : activeUntil !== null) return false
  if (!transition) return true
  const accepted = state === 'accepted_active' || state === 'accepted_inactive'
  if (accepted ? transition.acceptedAt === null || transition.acceptedAt > observedAt : transition.acceptedAt !== null) return false
  const prior = transition.predecessor
  return prior === null ||
    (prior.state === 'active' ? prior.expiresAt > observedAt :
      prior.state !== 'replaced' || (transition.acceptedAt !== null && transition.acceptedAt < prior.expiresAt))
})

export const delegationScopesQuery = z.strictObject({ after: delegationId.optional() })

export const delegationScopes = z.object({
  roles: z.array(z.object({ role: delegatedRole, scope })),
  options: z.array(z.object({ id: delegationId, name: z.string() })),
  next: delegationId.nullable(),
})

export const delegatedInvitationCreate = z.strictObject({
  email: z.string().trim().max(254).toLowerCase().pipe(z.email()),
  role: delegatedRole,
  scopeId: delegationId.nullable(),
  membershipExpiresAt: expiry,
})

export const invitationCursor = z.object({ at: expiry, id: delegationId })
export const delegatedInvitationsQuery = z.strictObject({
  beforeAt: expiry.optional(),
  beforeId: delegationId.optional(),
}).refine((input) => (input.beforeAt === undefined) === (input.beforeId === undefined))

export const delegatedInvitationList = z.object({
  entries: z.array(z.object({
    id: delegationId,
    email: z.email(),
    role: delegatedRole,
    eventName: z.string().nullable(),
    divisionName: z.string().nullable(),
    status: z.enum(['active', 'accepted', 'revoked', 'expired', 'invalidated']),
    replacesMandateId: delegationId.nullable(),
    issuedAt: expiry,
    expiresAt: expiry,
    membershipExpiresAt: expiry,
  })),
  next: invitationCursor.nullable(),
})

export const delegatedInvitationIssued = z.object({
  id: delegationId,
  token: z.string().regex(/^[a-f0-9]{64}$/),
  expiresAt: expiry,
  membershipExpiresAt: expiry,
})

export const delegatedMandateList = z.object({
  entries: z.array(z.object({
    id: delegationId,
    email: z.email(),
    role: delegatedRole,
    eventName: z.string().nullable(),
    divisionName: z.string().nullable(),
    expiresAt: expiry,
  })),
  next: delegationId.nullable(),
  summary: z.object({
    observedAt: expiry,
    active: z.number().int().nonnegative(),
    endingWithin7Days: z.number().int().nonnegative(),
    endingWithin30Days: z.number().int().nonnegative(),
  }).refine(value => value.endingWithin7Days <= value.endingWithin30Days &&
    value.endingWithin30Days <= value.active).optional(),
})

export const delegatedMandateRenewal = z.strictObject({
  expectedExpiresAt: expiry,
  expiresAt: expiry,
})

export const delegatedMandateHandover = z.strictObject({
  email: delegatedInvitationCreate.shape.email,
  expectedExpiresAt: expiry,
})

export const delegatedMandateRoleChange = z.strictObject({
  expectedRole: delegatedRole,
  role: delegatedRole,
})

export type DelegatedInvitationCreate = z.infer<typeof delegatedInvitationCreate>
export type DelegatedInvitationsQuery = z.infer<typeof delegatedInvitationsQuery>
export type DelegatedInvitationList = z.infer<typeof delegatedInvitationList>
export type DelegationScopes = z.infer<typeof delegationScopes>
export type DelegatedMandateList = z.infer<typeof delegatedMandateList>
export type DelegatedMandateRenewal = z.infer<typeof delegatedMandateRenewal>
export type DelegatedMandateHandover = z.infer<typeof delegatedMandateHandover>
export type DelegatedMandateRoleChange = z.infer<typeof delegatedMandateRoleChange>

export type DelegatedHandoverContinuity = z.infer<typeof delegatedHandoverContinuity>
