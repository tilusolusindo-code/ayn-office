import { z } from 'zod'
import { delegationId } from './delegation'
import { teamAttachmentMaxBytes, teamAttachmentName, teamAttachmentTypes } from './team'

export const financePath = (mandate: string) => '/api/v1/finance/' + encodeURIComponent(mandate)
export const financeId = z.uuid()
export const financeBook = z.enum(['organization','personal','merchandise','aid'])
export type FinanceBook = z.infer<typeof financeBook>
const direction = z.enum(['income', 'expense'])
const status = z.enum(['pending', 'approved', 'rejected', 'reconciled'])
const decision = z.enum(['approve', 'reject', 'reconcile'])
const version = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)

export const financeCreate = z.strictObject({
  id: financeId,
  eventId: financeId.nullable(),
  direction,
  book:financeBook.optional(),
  divisionId:delegationId.nullable().optional(),
  amountIdr: z.number().int().positive().max(1_000_000_000_000),
  occurredOn: z.iso.date(),
  memo: z.string().trim().min(1).max(200),
})

const validDivision = ({eventId,direction,divisionId}:z.infer<typeof financeCreate>)=>!divisionId||Boolean(eventId&&direction==='expense')
function validLedgerBook({eventId,book}:{eventId?:string|null;book?:FinanceBook}) {
  return !eventId || !book || book==='organization'
}
export const ledgerEntryCreate = financeCreate.refine(validDivision).refine(validLedgerBook)

export const financeDecision = z.strictObject({ action: decision, version, note: z.string().trim().max(1000), paidOn:z.iso.date().optional() })
  .refine(({ action, note, paidOn }) => (action === 'approve' || note.length > 0) && (action==='reconcile'||!paidOn))

export const financeQuery = z.strictObject({ eventId: financeId.optional(), after: financeId.optional() })
export const ledgerQuery = financeQuery.extend({book:financeBook.optional()}).refine(validLedgerBook)

export const financePage = z.object({
  entries: z.array(financeCreate.extend({ status, version, note: z.string(), kind:z.enum(['general','reimbursement']), paidOn:z.iso.date().nullable(), allowedActions: z.array(decision) })).max(20),
  next: financeId.nullable(),
  income: z.string().regex(/^\d+$/),
  expense: z.string().regex(/^\d+$/),
})

export const financeEvents = z.object({
  entries: z.array(z.object({ id: financeId, name: z.string() })).max(20),
  next: financeId.nullable(),
})

export type FinanceCreate = z.infer<typeof financeCreate>
export type FinanceDecision = z.infer<typeof financeDecision>
export type FinancePage = z.infer<typeof financePage>

const budgetScopeFields = {eventId:financeId.nullable().optional(),programId:financeId.nullable().optional(),divisionId:delegationId.nullable().optional()}
function validBudgetScope({eventId,programId,divisionId}:z.infer<typeof budgetScope>) {
  return (!eventId||!programId) && (!divisionId||Boolean(eventId))
}
export const budgetScope = z.strictObject(budgetScopeFields)
export const budgetQuery = budgetScope.extend({after:financeId.optional()}).refine(validBudgetScope)
export const budgetExport = budgetScope.refine(validBudgetScope)
export const financeScopeOptionsQuery = z.strictObject({eventId:financeId.optional(),after:delegationId.optional()})
export const financeScopeOptions = z.object({
  entries:z.array(z.object({id:delegationId,name:z.string()})).max(20), next:delegationId.nullable(),
})
export type BudgetScope = z.infer<typeof budgetScope>

const budgetFields = z.strictObject({
  id: financeId, ...budgetScopeFields, label: z.string().trim().min(1).max(160),
  quantity: z.number().int().min(1).max(100_000), unitPriceIdr: z.number().int().min(1).max(1_000_000_000_000),
})
export const budgetCreate = budgetFields.refine(validBudgetScope).refine(({ quantity, unitPriceIdr }) => quantity * unitPriceIdr <= 1_000_000_000_000)
const budgetAction = z.enum(['approve', 'reject'])
export const budgetDecision = z.strictObject({ action: budgetAction, version, note: z.string().trim().max(1000) })
  .refine(({ action, note }) => action === 'approve' || note.length > 0)
export const budgetPage = z.object({
  entries: z.array(budgetFields.extend({
    version, note: z.string(), status: z.enum(['pending', 'approved', 'rejected']),
    totalIdr: z.number().int().positive(), canReview: z.boolean(),
  })).max(20),
  next: financeId.nullable(),
  approvedBudget: z.string().regex(/^\d+$/),
  actualExpense: z.string().regex(/^\d+$/),
})
export type BudgetCreate = z.infer<typeof budgetCreate>
export type BudgetDecision = z.infer<typeof budgetDecision>
export type BudgetPage = z.infer<typeof budgetPage>

export const cashExport = z.strictObject({ eventId: financeId.nullable(), book:financeBook.optional(), start: z.iso.date(), end: z.iso.date() })
  .refine(({start,end})=>start<=end).refine(validLedgerBook)
export type CashExport = z.infer<typeof cashExport>

export const financeProofMaxBytes = teamAttachmentMaxBytes
export const financeProof = z.strictObject({name:teamAttachmentName,contentType:teamAttachmentTypes.exclude(['text/plain'])})
export const financeProofView = z.object({
  file:financeProof.extend({size:z.number().int().min(1).max(financeProofMaxBytes)}).nullable(),
  canUpload:z.boolean(),
  canDownload:z.boolean(),
})
export type FinanceProof = z.infer<typeof financeProof>
export type FinanceProofView = z.infer<typeof financeProofView>

export const reimbursementCreate = financeCreate.omit({direction:true,divisionId:true,book:true})
export const reimbursementPage = z.object({
  entries:z.array(reimbursementCreate.extend({eventName:z.string().nullable(),status,note:z.string(),paidOn:z.iso.date().nullable()})).max(20),
  next:financeId.nullable(),
})
export type ReimbursementCreate = z.infer<typeof reimbursementCreate>
export type ReimbursementPage = z.infer<typeof reimbursementPage>
