import { z } from 'zod'
import { poraLocationId } from './pora-gis'

const instant = z.iso.datetime({ precision: 3 }).refine(
  (value) => Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value,
)
export const agendaId = z.uuid()
export const workspaceId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
export const agendaVisibility = z.enum(['office', 'principal'])
const version = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)

const fields = {
  title: z.string().trim().min(1).max(160),
  location: z.string().trim().max(160),
  locationId: poraLocationId.nullable().optional(),
  notes: z.string().trim().max(2000),
  startsAt: instant,
  endsAt: instant,
}

const chronological = <T extends { startsAt: string; endsAt: string }>(value: T) =>
  Date.parse(value.startsAt) < Date.parse(value.endsAt)

export const agendaCreate = z.strictObject({
  ...fields, id: agendaId, visibility: agendaVisibility,
}).refine(chronological, { path: ['endsAt'] })

export const agendaUpdate = z.strictObject({ ...fields, version }).refine(
  chronological, { path: ['endsAt'] },
)
export const agendaCancel = z.strictObject({ version })
export const agendaCursor = z.object({ start: instant, id: agendaId })
export const agendaRange = z.strictObject({
  from: instant,
  to: instant,
  afterStart: instant.optional(),
  afterId: agendaId.optional(),
}).refine((value) => {
  const duration = Date.parse(value.to) - Date.parse(value.from)
  return duration > 0 && duration <= 32 * 24 * 3600 * 1000
    && (value.afterStart === undefined) === (value.afterId === undefined)
})

export const agendaEntry = z.object({
  ...fields,
  id: agendaId,
  version,
  status: z.enum(['scheduled', 'cancelled']),
  visibility: agendaVisibility,
  hasConflict: z.boolean(),
})

export const agendaPage = z.object({
  entries: z.array(agendaEntry),
  next: agendaCursor.nullable(),
})

export type AgendaEntry = z.infer<typeof agendaEntry>
export type AgendaCreate = z.infer<typeof agendaCreate>
export type AgendaUpdate = z.infer<typeof agendaUpdate>
export type AgendaRange = z.infer<typeof agendaRange>

export const agendaPath = (workspace: string) => `/api/v1/workspaces/${encodeURIComponent(workspace)}/agenda`

export const briefingRange = z.strictObject({ from: instant, to: instant }).refine((range) => {
  const duration = Date.parse(range.to) - Date.parse(range.from)
  return duration > 0 && duration <= 26 * 3600 * 1000
})

export const agendaBriefing = z.object({
  scheduled: z.number().int().nonnegative(),
  cancelled: z.number().int().nonnegative(),
  conflicts: z.number().int().nonnegative(),
  upcoming: z.array(agendaEntry.pick({ id: true, title: true, startsAt: true, endsAt: true, hasConflict: true })),
})

export type BriefingRange = z.infer<typeof briefingRange>
