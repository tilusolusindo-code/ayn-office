import {z} from 'zod'
import {annualPoraCoveragePath,annualPoraCoverageQuery,annualPoraCoverageResponse} from './annual-pora-coverage'
import type {AnnualPoraCoverageCursor} from './annual-pora-coverage'

const count=z.int().nonnegative()

export const annualPoraBookQuery=annualPoraCoverageQuery.safeExtend({
  comparison:z.literal('book').optional(),
}).refine(q=>!q.comparison||q.evidence==='finance')

export const annualPoraBookResponse=annualPoraCoverageResponse.safeExtend({
  bookComparison:z.strictObject({
    basis:z.literal('current_book_against_exact_frozen_lpj'),
    compared:count,matching:count,differing:count,withoutExactSnapshot:count,
    changes:z.strictObject({approvedBudget:count,acceptedIncome:count,acceptedExpense:count,reconciledExpense:count}),
  }).nullable().optional(),
}).refine(r=>{
  const b=r.bookComparison,e=r.financeEvidence
  if(!b)return true
  return Boolean(e&&b.compared===e.exactSnapshots&&b.matching+b.differing===b.compared&&
    b.compared+b.withoutExactSnapshot===r.counts.completedEvents&&
    Object.values(b.changes).every(n=>n<=b.differing)&&Object.values(b.changes).reduce((sum,n)=>sum+n,0)>=b.differing)
})

export const annualPoraBookPath=(workspaceId:string,mandateId:string,year:number,cursor:AnnualPoraCoverageCursor|undefined,
  periods:true|'observed',compare:boolean)=>
  annualPoraCoveragePath(workspaceId,mandateId,year,cursor,true,periods)+(compare?'&comparison=book':'')
