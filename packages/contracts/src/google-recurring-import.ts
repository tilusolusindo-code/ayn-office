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
