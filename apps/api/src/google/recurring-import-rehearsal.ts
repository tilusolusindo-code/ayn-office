import {recurringDayImportReceipt,recurringImportReceipt} from '../../../../packages/contracts/src/google-recurring-import'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import {scopePostgres} from '../postgres/request-scope'

export type RecurringScope={ workspace:string;subject:string;email:string;token:string;mandateId:string }
export type RecurringSource={ googleSubject:string;calendarId:string;generation:string;seriesId:string }
export type RecurringSelection={
  id:string; revision:string; eventId:string; etag:string; title:string
  originalMs:number; startMs:number; endMs:number
}
export type RecurringDaySelection={
  id:string; revision:string; eventId:string; title:string
  originalStartDate:string; startDate:string; endDateExclusive:string
}
export function recurringImportStore(db:QueryClient & TransactionClient){
  return {
    async allowed(s:RecurringScope) {
      const scoped=scopePostgres(db,s.subject,s.token,s.mandateId)
      return (await scoped.query<{ok:boolean}>(
        'SELECT ayn_office.google_all_day_has_access($1,$2) AS ok',[s.workspace,s.email])).rows[0]?.ok===true
    },
    async acceptDays(s:RecurringScope,source:RecurringSource,selected:readonly RecurringDaySelection[]){
      const scoped=scopePostgres(db,s.subject,s.token,s.mandateId)
      return scoped.transaction(async tx=>{
        const {rows:[row]}=await tx.query<{result:unknown}>(
          'SELECT ayn_office.google_recurring_day_accept($1,$2,$3,$4,$5,$6,$7::jsonb) AS result',
          [s.workspace,s.email,source.calendarId,source.googleSubject,source.generation,source.seriesId,JSON.stringify(selected)])
        if(row?.result==null)return null
        const receipt=recurringDayImportReceipt.parse(row.result)
        if(receipt.entries.length!==selected.length||receipt.entries.some((item,i)=>item.id!==selected[i]?.id))
          throw new Error('Unexpected recurring date import receipt')
        return receipt
      })
    },
    async accept(s:RecurringScope,source:RecurringSource,selected:readonly RecurringSelection[]){
      const scoped=scopePostgres(db,s.subject,s.token,s.mandateId)
      return scoped.transaction(async tx=>{
        const {rows:[row]}=await tx.query<{result:unknown}>(
          'SELECT ayn_office.google_recurring_accept($1,$2,$3,$4,$5,$6,$7::jsonb) AS result',
          [s.workspace,s.email,source.calendarId,source.googleSubject,source.generation,source.seriesId,JSON.stringify(selected)])
        if(row?.result==null)return null
        const receipt=recurringImportReceipt.parse(row.result)
        if(receipt.entries.length!==selected.length||receipt.entries.some((item,i)=>item.id!==selected[i]?.id))
          throw new Error('Unexpected recurring import receipt')
        return receipt
      })
    },
  }
}
