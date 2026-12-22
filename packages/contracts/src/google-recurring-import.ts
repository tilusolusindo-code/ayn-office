import {z} from 'zod'
import {delegationId} from './delegation'
import {googleCalendarId,googleCalendarInstant} from './google-calendar'

export const recurringPreviewInput=z.strictObject({seriesId:googleCalendarId,from:googleCalendarInstant,toExclusive:googleCalendarInstant})
const digest=z.string().regex(/^[a-f0-9]{64}$/)
export const recurringImportCommand=recurringPreviewInput.extend({
  mandateId:delegationId,consent:z.literal(true),
  selected:z.array(z.strictObject({id:digest,revision:digest})).min(1).max(20),
}).refine(({selected})=>new Set(selected.map(x=>x.id)).size===selected.length)
export const recurringImportReceipt=z.strictObject({
  entries:z.array(z.strictObject({id:digest,agendaId:z.uuid(),status:z.enum(['created','existing'])})).min(1).max(20),
})

const civilDate=z.iso.date().refine(value=>value>='1970-01-01')
export const recurringDayPreviewInput=z.strictObject({
  seriesId:googleCalendarId,fromDate:civilDate,toDateExclusive:civilDate,
})
const orderedDayWindow=(input:{fromDate:string;toDateExclusive:string})=>
  input.fromDate<input.toDateExclusive&&Date.parse(input.toDateExclusive)-Date.parse(input.fromDate)<=32*86_400_000
export const recurringSeriesDiscoveryInput=z.strictObject({fromDate:civilDate,toDateExclusive:civilDate}).refine(orderedDayWindow)
export const recurringDayWindowInput=recurringDayPreviewInput.refine(orderedDayWindow)
export const recurringDayImportCommand=recurringDayPreviewInput.extend({
  mandateId:delegationId,consent:z.literal(true),
  selected:z.array(z.strictObject({id:digest,revision:digest})).min(1).max(20),
}).refine(({selected})=>new Set(selected.map(x=>x.id)).size===selected.length).refine(orderedDayWindow)
export const recurringDayImportReceipt=z.strictObject({
  entries:z.array(z.strictObject({id:digest,officeEntryId:z.uuid(),status:z.enum(['created','existing'])})).min(1).max(20),
})
