import {z} from 'zod'

const year=z.number().int().min(2000).max(2098)
const integer=z.string().max(80).regex(/^(?:0|[1-9][0-9]*)$/)
const signedInteger=z.string().max(81).regex(/^(?:0|-?[1-9][0-9]*)$/)
const workspaceKey=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)
export const annualCashQuery=z.strictObject({
  year:z.string().regex(/^20[0-9]{2}$/).transform(Number).pipe(year),
  workspaceId:workspaceKey,
  includeReconciliation:z.literal('yes').optional(),
})

const movement={income:integer,expense:integer,netMovement:signedInteger}
export const annualCashResponse=z.strictObject({
  year,timezone:z.literal('Asia/Jakarta'),currency:z.literal('IDR'),from:z.iso.date(),toExclusive:z.iso.date(),
  census:z.literal('current_approved_or_reconciled_organization_and_event_postings'),
  basis:z.literal('posting_date_uses_paid_date_for_reconciled_reimbursements'),
  gross:z.strictObject({label:z.literal('ledger_postings_including_possible_internal_transfers'),...movement}),
  external:z.strictObject({
    label:z.literal('cash_movement_excluding_verified_paired_internal_transfers'),...movement,
    removedPairedTransferVolume:integer,
  }).nullable(),
  coverage:z.strictObject({
    state:z.enum(['no_postings','classified_current_postings','external_total_withheld']),
    posted:integer,external:integer,verifiedTransferPairs:integer,missingClassification:integer,invalidTransferLegs:integer,
    limitation:z.literal('does_not_attest_historical_snapshot_or_source_completeness'),
  }),
  reconciliation:z.strictObject({
    basis:z.literal('invalid_internal_transfer_legs_current_cohort'),
    counterpartNotCurrent:integer,conflictingEvidence:integer,unsupportedShape:integer,
  }).optional(),
}).refine(report=>{
  if((report.external!==null)!==(report.coverage.state==='classified_current_postings'))return false
  if(!report.reconciliation)return true
  const {counterpartNotCurrent,conflictingEvidence,unsupportedShape}=report.reconciliation
  const expected=report.coverage.invalidTransferLegs
  if(![counterpartNotCurrent,conflictingEvidence,unsupportedShape,expected]
    .every(value=>integer.safeParse(value).success))return false
  return BigInt(counterpartNotCurrent)+BigInt(conflictingEvidence)+BigInt(unsupportedShape)===BigInt(expected)
})
export type AnnualCashResponse=z.infer<typeof annualCashResponse>

export function annualCashPath(mandateId:string,workspaceId:string,year:number,includeReconciliation=false) {
  const query=new URLSearchParams({workspaceId,year:String(year)})
  if(includeReconciliation)query.set('includeReconciliation','yes')
  return `/api/v1/finance/${encodeURIComponent(mandateId)}/annual-cash?${query}`
}
