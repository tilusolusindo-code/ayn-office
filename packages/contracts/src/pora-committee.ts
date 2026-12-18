import { z } from 'zod'
import { delegationId } from './delegation'

export const committeeDivisionsQuery = z.strictObject({ after: delegationId.optional() })
export const committeeMembersQuery = committeeDivisionsQuery.extend({ divisionId: delegationId.optional() })

export const committeeDivisionsPage = z.object({
  entries: z.array(z.object({ id: delegationId, name: z.string() })).max(20),
  next: delegationId.nullable(),
})

export const committeeMembersPage = z.object({
  entries: z.array(z.object({
    mandateId: delegationId,
    email: z.email(),
    role: z.enum(['event_lead', 'division_lead', 'member']),
    divisionName: z.string().nullable(),
    expiresAt: z.iso.datetime({ precision: 3 }),
  })).max(20),
  next: delegationId.nullable(),
})

export type CommitteeDivisionsPage = z.infer<typeof committeeDivisionsPage>
export type CommitteeMembersQuery = z.infer<typeof committeeMembersQuery>
export type CommitteeMembersPage = z.infer<typeof committeeMembersPage>
