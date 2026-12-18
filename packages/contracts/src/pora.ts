import { z } from 'zod'
import { poraLocationId } from './pora-gis'

export const poraPath = (mandate: string) => '/api/v1/pora/' + encodeURIComponent(mandate)
export const poraId = z.uuid()
export const poraStatus = z.enum(['planned', 'active', 'completed', 'cancelled'])
export type PoraStatus = z.infer<typeof poraStatus>
const version = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
const instant = z.iso.datetime({ precision: 3 }).refine((value) => Number.isFinite(Date.parse(value)) && new Date(Date.parse(value)).toISOString() === value)
const programFields = { name: z.string().trim().min(1).max(160), description: z.string().trim().max(2000) }
const eventFields = {
  ...programFields, venue: z.string().trim().max(160), startsAt: instant, endsAt: instant,
  locationId: poraLocationId.nullable().optional(),
}
const validInterval = ({ startsAt, endsAt }: { startsAt: string; endsAt: string }) => Date.parse(endsAt) > Date.parse(startsAt)
export const poraProgramCreate = z.strictObject({ id: poraId, ...programFields })
export const poraProgramUpdate = z.strictObject({ ...programFields, version, status: poraStatus })
export const poraEventCreate = z.strictObject({ id: poraId, programId: poraId, ...eventFields }).refine(validInterval)
export const poraEventUpdate = z.strictObject({ ...eventFields, version, status: poraStatus }).refine(validInterval)
export const poraProgramsQuery = z.strictObject({ after: poraId.optional() })
export const poraEventsQuery = z.strictObject({ after: poraId.optional(), programId: poraId.optional() })
const programEntry = z.object({ id: poraId, ...programFields, status: poraStatus, version, finalReports: z.number().int().nonnegative() })
const eventEntry = z.object({
  id: poraId, programId: poraId, programName: z.string(), programStatus: poraStatus,
  ...eventFields, status: poraStatus, version,
})
export const poraProgramsPage = z.object({ entries: z.array(programEntry).max(20), next: poraId.nullable() })
export const poraEventsPage = z.object({ canManage: z.boolean(), entries: z.array(eventEntry).max(20), next: poraId.nullable() })
export type PoraProgramCreate = z.infer<typeof poraProgramCreate>
export type PoraProgramUpdate = z.infer<typeof poraProgramUpdate>
export type PoraEventCreate = z.infer<typeof poraEventCreate>
export type PoraEventUpdate = z.infer<typeof poraEventUpdate>
export type PoraProgramsPage = z.infer<typeof poraProgramsPage>
export type PoraEventsPage = z.infer<typeof poraEventsPage>
export type PoraEventsQuery = z.infer<typeof poraEventsQuery>

const reportFields = {
  results: z.string().trim().min(1).max(1500),
  evaluation: z.string().trim().min(1).max(1500),
  followUp: z.string().trim().max(1000),
}
export const poraReportDraft = z.strictObject({ ...reportFields, version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) })
export const poraReportApproval = z.strictObject({ version })
const reportAmount = z.string().regex(/^\d+$/)
const poraReportFinance = z.object({
  approvedBudget:reportAmount, acceptedIncome:reportAmount, acceptedExpense:reportAmount, reconciledExpense:reportAmount,
  capturedAt:z.iso.datetime(),
})
export const poraReportView = z.object({
  report: z.object({ ...reportFields, version, status: z.enum(['draft','final']) }).nullable(),
  canEdit: z.boolean(),
  canApprove: z.boolean(),
  finance: poraReportFinance.nullable(),
})
export type PoraReportDraft = z.infer<typeof poraReportDraft>
export type PoraReportView = z.infer<typeof poraReportView>
