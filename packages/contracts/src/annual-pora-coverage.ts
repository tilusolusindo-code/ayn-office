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
  periods:z.enum(['activity','observed']).optional(),
}).refine(q=>(q.afterStartMs===undefined)===(q.afterId===undefined))
const observedFields=['officeAgenda','agendaAddedAfterYearClose','agendaEditedAfterYearClose','agendaTimingUnknown','lpjFinalizedAfterYearClose'] as const
const observedCount=z.strictObject({officeAgenda:count,agendaAddedAfterYearClose:count,agendaEditedAfterYearClose:count,
  agendaTimingUnknown:count,lpjFinalizedAfterYearClose:count}).refine(v=>
  v.agendaAddedAfterYearClose+v.agendaEditedAfterYearClose+v.agendaTimingUnknown<=v.officeAgenda)
export type AnnualOfficeObservedCount=z.infer<typeof observedCount>
const observation=z.strictObject({
  kind:z.literal('current_rows_not_historical_snapshot'),checkedAt:z.iso.datetime(),yearClosesAt:z.iso.datetime(),
  period:z.enum(['open','closed']),agendaBasis:z.literal('scheduled_office_starts_wib'),
  lpjBasis:z.literal('verified_lpj_at_observation_attributed_to_event_start_wib'),
  corrections:z.literal('current_changes_may_refresh_this_view_never_rewrite_sealed_archives'),
  monthly:z.array(observedCount).length(12),quarterly:z.array(observedCount).length(4),annual:observedCount,
})
const activityCount=z.strictObject({completedEvents:count,finalLpj:count,unverifiedLpj:count})
  .refine(v=>v.completedEvents===v.finalLpj+v.unverifiedLpj)
export type AnnualPoraActivityCount=z.infer<typeof activityCount>
export const annualPoraCoverageResponse=z.strictObject({
  year,timezone:z.literal('Asia/Jakarta'),from:z.iso.date(),toExclusive:z.iso.date(),
  census:z.literal('current_completed_event_start_wib'),
  coverage:z.enum(['period_open','no_eligible_events','all_lpj_final','lpj_incomplete']),
  counts:z.strictObject({completedEvents:count,finalLpj:count,unverifiedLpj:count}),
  periodCounts:z.strictObject({monthly:z.array(activityCount).length(12),quarterly:z.array(activityCount).length(4)}).optional(),
  observation:observation.optional(),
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
  const o=r.observation
  if(o&&(!p || o.yearClosesAt!==new Date(Date.UTC(r.year+1,0,1)-7*3600000).toISOString()||
    (o.period==='closed')!==(Date.parse(o.checkedAt)>=Date.parse(o.yearClosesAt))||
    observedFields.some(key=>o.monthly.reduce((sum,row)=>sum+row[key],0)!==o.annual[key]||
      o.quarterly.some((bucket,i)=>o.monthly.slice(3*i,3*i+3).reduce((sum,row)=>sum+row[key],0)!==bucket[key]))||
    o.monthly.some((row,i)=>row.lpjFinalizedAfterYearClose>p.monthly[i]!.finalLpj)||
    (o.period==='open'&&o.annual.agendaAddedAfterYearClose+o.annual.agendaEditedAfterYearClose+o.annual.lpjFinalizedAfterYearClose!==0)))return false
  const e=r.financeEvidence
  if(!e)return true
  return r.annualCash!==null&&e.exactSnapshots+e.missingSnapshots+e.mismatchedSnapshots===r.counts.finalLpj
    &&(e.frozenApprovedBudgetIdr!==null)===(r.coverage==='all_lpj_final'&&r.counts.completedEvents>0
      &&e.exactSnapshots===r.counts.completedEvents)
})
export type AnnualPoraCoverageResponse=z.infer<typeof annualPoraCoverageResponse>
export const annualPoraCoveragePath=(workspaceId:string,mandateId:string,year:number,cursor?:AnnualPoraCoverageCursor,includeFinanceEvidence=false,includeActivityPeriods:boolean|'observed'=false)=>
  `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/analytics/annual-pora-coverage?${new URLSearchParams({mandateId,year:String(year),...(includeFinanceEvidence?{evidence:'finance'}:{}),
    ...(includeActivityPeriods?{periods:includeActivityPeriods==='observed'?'observed':'activity'}:{}),
    ...(cursor?{afterStartMs:String(cursor.afterStartMs),afterId:cursor.afterId}:{})})}`
