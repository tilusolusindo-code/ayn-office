import {z} from 'zod'

const integer=z.string().max(80).regex(/^(?:0|[1-9][0-9]*)$/)
const count=z.int().nonnegative()
const year=z.int().min(2000).max(2098)
const fields=['approvedBudget','acceptedIncome','acceptedExpense','reconciledExpense'] as const
const money=z.strictObject({
  approvedBudget:integer,acceptedIncome:integer,acceptedExpense:integer,reconciledExpense:integer,
})
const discrepancy=z.discriminatedUnion('state',[
  z.strictObject({state:z.literal('missing_eligible_snapshot')}),
  z.strictObject({state:z.literal('snapshot_provenance_mismatch')}),
  z.strictObject({
    state:z.enum(['matches_current_book','differs_from_current_book']),
    frozen:money,observed:money,deltas:z.array(z.enum(fields)).max(4),capturedAt:z.iso.datetime(),
  }),
])
const exactId=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const startMs=z.int().min(946659600000).max(4102444800000)
export const annualPoraCoverageCursor=z.strictObject({afterStartMs:startMs,afterId:exactId})
export type AnnualPoraCoverageCursor=z.infer<typeof annualPoraCoverageCursor>
export const annualPoraCoverageQuery=z.strictObject({
  mandateId:z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  year:z.string().regex(/^20[0-9]{2}$/).transform(Number).pipe(year),
  afterStartMs:z.string().regex(/^[0-9]{12,13}$/).transform(Number).pipe(startMs).optional(),
  afterId:exactId.optional(),
  evidence:z.literal('finance').optional(),
  periods:z.literal('activity').optional(),
}).refine(q=>(q.afterStartMs===undefined)===(q.afterId===undefined))
const activityCount=z.strictObject({completedEvents:count,finalLpj:count,unverifiedLpj:count})
  .refine(v=>v.completedEvents===v.finalLpj+v.unverifiedLpj)
export type AnnualPoraActivityCount=z.infer<typeof activityCount>
export const annualPoraCoverageResponse=z.strictObject({
  year,timezone:z.literal('Asia/Jakarta'),from:z.iso.date(),toExclusive:z.iso.date(),
  census:z.literal('current_completed_event_start_wib'),
  coverage:z.enum(['period_open','no_eligible_events','all_lpj_final','lpj_incomplete']),
  counts:z.strictObject({completedEvents:count,finalLpj:count,unverifiedLpj:count}),
  periodCounts:z.strictObject({monthly:z.array(activityCount).length(12),quarterly:z.array(activityCount).length(4)}).optional(),
  events:z.array(z.strictObject({
    eventId:z.string(),eventName:z.string(),programId:z.string(),
    lpj:z.enum(['event_not_ended_at_cutoff','draft','missing','not_final_at_cutoff','invalid_finalization','final']),
    reportVersion:z.int().positive().nullable(),
    finance:discrepancy.nullable(),
  })).max(20),
  next:annualPoraCoverageCursor.nullable(),
  financeEvidence:z.strictObject({exactSnapshots:count,missingSnapshots:count,mismatchedSnapshots:count,
    frozenApprovedBudgetIdr:integer.nullable(),
  }).nullable().optional(),
  annualCash:z.strictObject({state:z.literal('withheld'),
    reason:z.literal('event_snapshots_not_annual_books_and_transfer_provenance_missing'),
  }).nullable(),
}).refine(r=>{
  const p=r.periodCounts
  if(p&&(['completedEvents','finalLpj','unverifiedLpj'] as const).some(key=>
    p.monthly.reduce((sum,row)=>sum+row[key],0)!==r.counts[key]||
    p.quarterly.some((bucket,i)=>p.monthly.slice(3*i,3*i+3).reduce((sum,row)=>sum+row[key],0)!==bucket[key])))return false
  const e=r.financeEvidence
  if(!e)return true
  return r.annualCash!==null&&e.exactSnapshots+e.missingSnapshots+e.mismatchedSnapshots===r.counts.finalLpj
    &&(e.frozenApprovedBudgetIdr!==null)===(r.coverage==='all_lpj_final'&&r.counts.completedEvents>0
      &&e.exactSnapshots===r.counts.completedEvents)
})
export type AnnualPoraCoverageResponse=z.infer<typeof annualPoraCoverageResponse>
export const annualPoraCoveragePath=(workspaceId:string,mandateId:string,year:number,cursor?:AnnualPoraCoverageCursor,includeFinanceEvidence=false,includeActivityPeriods=false)=>
  `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/analytics/annual-pora-coverage?${new URLSearchParams({mandateId,year:String(year),...(includeFinanceEvidence?{evidence:'finance'}:{}),
    ...(includeActivityPeriods?{periods:'activity'}:{}),
    ...(cursor?{afterStartMs:String(cursor.afterStartMs),afterId:cursor.afterId}:{})})}`
