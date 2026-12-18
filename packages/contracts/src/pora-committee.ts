import { z } from 'zod'
import { delegatedInvitationCreate, delegationId } from './delegation'

export const committeeDivisionsQuery = z.strictObject({ after: delegationId.optional() })
export const committeeMembersQuery = committeeDivisionsQuery.extend({ divisionId: delegationId.optional() })
const name = z.string().trim().min(1).max(160)
const version = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
export const committeeDivisionCreate = z.strictObject({ id: z.uuid(), name })
export const committeeDivisionUpdate = z.strictObject({ name, version })
const committeeRole = z.enum(['event_lead', 'division_lead', 'member'])
export const committeeInvitationCreate = delegatedInvitationCreate.omit({ role: true, scopeId: true }).extend({
  divisionId: delegationId.nullable(),
})

export const committeeDivisionsPage = z.object({
  canManage: z.boolean(),
  invitationRole: committeeRole.nullable(),
  entries: z.array(z.object({ id: delegationId, name: z.string(), version })).max(20),
  next: delegationId.nullable(),
})

export const committeeMembersPage = z.object({
  entries: z.array(z.object({
    mandateId: delegationId,
    email: z.email(),
    role: committeeRole,
    divisionName: z.string().nullable(),
    expiresAt: z.iso.datetime({ precision: 3 }),
  })).max(20),
  next: delegationId.nullable(),
})

export const committeeHistoryPage = z.object({
  entries: z.array(committeeMembersPage.shape.entries.element.extend({
    startsAt: z.iso.datetime({ precision: 3 }),
    revokedAt: z.iso.datetime({ precision: 3 }).nullable(),
  })).max(20),
  next: delegationId.nullable(),
})

export type CommitteeDivisionsPage = z.infer<typeof committeeDivisionsPage>
export type CommitteeMembersQuery = z.infer<typeof committeeMembersQuery>
export type CommitteeMembersPage = z.infer<typeof committeeMembersPage>
export type CommitteeDivisionCreate = z.infer<typeof committeeDivisionCreate>
export type CommitteeDivisionUpdate = z.infer<typeof committeeDivisionUpdate>
export type CommitteeHistoryPage = z.infer<typeof committeeHistoryPage>
