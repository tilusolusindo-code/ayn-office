import { z } from 'zod'

export const ACCESS_NOTIFICATIONS_PATH = '/api/v1/access/notifications'
export const accessNotificationId = z.string().regex(/^[tac]?[0-9a-f]{32}$/)
const instant = z.iso.datetime({ precision: 3 })

export const accessNotificationsQuery = z.strictObject({
  beforeAt: instant.optional(),
  beforeId: accessNotificationId.optional(),
}).refine(({ beforeAt, beforeId }) => (beforeAt === undefined) === (beforeId === undefined))

export const accessNotificationsPage = z.object({
  entries: z.array(z.object({
    id: accessNotificationId,
    kind: z.enum(['granted', 'renewed', 'handover', 'revoked',
      'task_assigned', 'task_started', 'task_submitted', 'task_returned', 'task_completed',
      'task_due_soon', 'task_overdue', 'task_commented', 'task_reassigned',
      'approval_requested', 'approval_approved', 'approval_rejected', 'approval_withdrawn']),
    scope: z.object({
      workspaceName: z.string(),
      eventName: z.string().nullable(),
      divisionName: z.string().nullable(),
    }).nullable(),
    task: z.object({ title: z.string(), dueAt: instant }).optional(),
    approval: z.object({ title: z.string() }).optional(),
    createdAt: instant,
    readAt: instant.nullable(),
  })),
  next: z.object({ at: instant, id: accessNotificationId }).nullable(),
})

export const accessNotificationRead = z.object({ readAt: instant })

export type AccessNotificationsQuery = z.infer<typeof accessNotificationsQuery>
export type AccessNotificationsPage = z.infer<typeof accessNotificationsPage>
