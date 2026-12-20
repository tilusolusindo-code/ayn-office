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
const assignmentGeneration = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
export const teamChecklistMaxItems = 20
export const teamChecklistItemId = z.uuid()
export const teamChecklistCreate = z.strictObject({
  id: teamChecklistItemId, label: z.string().trim().min(1).max(160), version,
})
export const teamChecklistChange = z.strictObject({
  action: z.enum(['complete', 'reopen', 'remove']), version,
})
export const teamChecklistItem = z.object({
  id: teamChecklistItemId, label: z.string().min(1).max(160), completed: z.boolean(),
})
export const teamTaskTransition = z.strictObject({ version, status: teamTaskStatus })

export const teamTaskView = teamTaskCreate.extend({
  assigneeEmail: z.email(),
  status: teamTaskStatus,
  version,
  allowedStatuses: z.array(teamTaskStatus),
  checklist: z.array(teamChecklistItem).max(teamChecklistMaxItems),
  canManageChecklist: z.boolean(),
  canCheckItems: z.boolean(),
  assignmentGeneration,
  canTransfer: z.boolean(),
})

export const teamTasksPage = z.object({
  entries: z.array(teamTaskView),
  next: cursor.nullable(),
})

export type TeamMembersPage = z.infer<typeof teamMembersPage>
export type TeamTasksPage = z.infer<typeof teamTasksPage>
export type TeamTasksQuery = z.infer<typeof teamTasksQuery>
export type TeamTaskCreate = z.infer<typeof teamTaskCreate>
export type TeamTaskTransition = z.infer<typeof teamTaskTransition>

export type TeamChecklistCreate = z.infer<typeof teamChecklistCreate>
export type TeamChecklistChange = z.infer<typeof teamChecklistChange>

export const teamCommentId = z.uuid()
export const teamCommentCreate = z.strictObject({
  id: teamCommentId, body: z.string().trim().min(1).max(2000), assignmentGeneration,
})
export const teamCommentsQuery = z.strictObject({
  beforeAt: instant.optional(), beforeId: teamCommentId.optional(),
}).refine(({ beforeAt, beforeId }) => (beforeAt === undefined) === (beforeId === undefined))
export const teamCommentsPage = z.object({
  canComment: z.boolean(), assignmentGeneration,
  entries: z.array(teamCommentCreate.extend({
    authorMandateId: delegationId, authorEmail: z.email(), authorRole: teamRole, createdAt: instant,
  })).max(20),
  next: cursor.nullable(),
})

export type TeamCommentCreate = z.infer<typeof teamCommentCreate>
export type TeamCommentsQuery = z.infer<typeof teamCommentsQuery>
export type TeamCommentsPage = z.infer<typeof teamCommentsPage>

export const teamTransferInput = z.strictObject({
  version, newAssigneeMandateId: delegationId,
  dueAt: instant, reason: z.string().trim().min(1).max(1000),
})
export const teamTransferOptions = teamMembersPage.extend({ version })
export type TeamTransferInput = z.infer<typeof teamTransferInput>
export type TeamTransferOptions = z.infer<typeof teamTransferOptions>

export const teamAttachmentMaxBytes = 5 * 1024 * 1024
export const teamAttachmentMaxFiles = 10
export const teamAttachmentId = z.uuid()
export const teamAttachmentName = z.string().trim().min(1).max(120).refine((name) =>
  !name.includes('/') && !name.includes('\\') && name !== '.' && name !== '..' &&
  !Array.from(name).some((character) => {
    const code = character.charCodeAt(0)
    return code < 32 || code === 127 || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)
  }))
export const teamAttachmentTypes = z.enum(['application/pdf', 'image/png', 'image/jpeg', 'text/plain'])
export const teamAttachmentCreate = z.strictObject({
  id: teamAttachmentId, assignmentGeneration, name: teamAttachmentName, contentType: teamAttachmentTypes,
})
export const teamAttachmentDownloadQuery = z.strictObject({
  generation: z.string().regex(/^[1-9][0-9]*$/).transform(Number).pipe(assignmentGeneration),
})
export const teamAttachmentsPage = z.object({
  canUpload: z.boolean(), assignmentGeneration,
  entries: z.array(teamAttachmentCreate.extend({
    size: z.number().int().min(1).max(teamAttachmentMaxBytes),
    authorEmail: z.email(), createdAt: instant,
  })).max(teamAttachmentMaxFiles),
})
export type TeamAttachmentCreate = z.infer<typeof teamAttachmentCreate>
export type TeamAttachmentsPage = z.infer<typeof teamAttachmentsPage>
