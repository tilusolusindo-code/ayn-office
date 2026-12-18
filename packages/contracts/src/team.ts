import { z } from 'zod'
import { delegationId } from './delegation'

const instant = z.iso.datetime({ precision: 3 })
const cursor = z.object({ at: instant, id: z.uuid() })
export const teamTaskId = z.uuid()
export const teamRole = z.enum(['owner', 'assistant', 'event_lead', 'division_lead', 'member', 'treasurer', 'administrator'])
export const teamTaskStatus = z.enum(['assigned', 'in_progress', 'submitted', 'completed'])

export const teamPath = (mandate: string) => '/api/v1/team/' + encodeURIComponent(mandate)

export const teamMembersPage = z.object({
  entries: z.array(z.object({
    mandateId: delegationId,
    email: z.email(),
    role: teamRole,
    eventName: z.string().nullable(),
    divisionName: z.string().nullable(),
    expiresAt: instant,
  })),
  next: delegationId.nullable(),
})

export const teamTasksQuery = z.strictObject({
  beforeAt: instant.optional(), beforeId: teamTaskId.optional(),
}).refine(({ beforeAt, beforeId }) => (beforeAt === undefined) === (beforeId === undefined))

export const teamTaskCreate = z.strictObject({
  id: teamTaskId,
  assigneeMandateId: delegationId,
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000),
  dueAt: instant,
})

const version = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
export const teamTaskTransition = z.strictObject({ version, status: teamTaskStatus })

export const teamTasksPage = z.object({
  entries: z.array(teamTaskCreate.extend({
    assigneeEmail: z.email(),
    status: teamTaskStatus,
    version,
    allowedStatuses: z.array(teamTaskStatus),
  })),
  next: cursor.nullable(),
})

export type TeamMembersPage = z.infer<typeof teamMembersPage>
export type TeamTasksPage = z.infer<typeof teamTasksPage>
export type TeamTasksQuery = z.infer<typeof teamTasksQuery>
export type TeamTaskCreate = z.infer<typeof teamTaskCreate>
export type TeamTaskTransition = z.infer<typeof teamTaskTransition>
