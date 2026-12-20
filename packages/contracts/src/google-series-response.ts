import {z} from 'zod'
import {googleCalendarId,googleCalendarInstant} from './google-calendar'

// Browser-facing response shapes of the loopback Calendar series routes. Request and receipt
// contracts live in google-recurring-import.ts; these only describe what the server returns.
const digest=z.string().regex(/^[a-f0-9]{64}$/)
const civilDate=z.iso.date()
const title=z.string().min(1).max(160)

export const googleSeriesDiscoveryResponse=z.object({
  series:z.array(z.object({seriesId:googleCalendarId,title,shape:z.enum(['timed','all_day'])})).max(8),
  complete:z.boolean(),
})

const timedOccurrence=z.discriminatedUnion('status',[
  z.object({status:z.literal('cancelled'),id:digest,originalStartAt:googleCalendarInstant}),
  z.object({status:z.literal('confirmed'),id:digest,originalStartAt:googleCalendarInstant,title,
    startsAt:googleCalendarInstant,endsAt:googleCalendarInstant,revision:digest.optional()}),
])
const dayOccurrence=z.discriminatedUnion('status',[
  z.object({status:z.literal('cancelled'),id:digest,originalStartDate:civilDate}),
  z.object({status:z.literal('confirmed'),id:digest,originalStartDate:civilDate,title,
    startDate:civilDate,endDateExclusive:civilDate,revision:digest}),
])

export const googleTimedSeriesPreview=z.object({occurrences:z.array(timedOccurrence).max(100),complete:z.boolean()})
export const googleDaySeriesPreview=z.object({occurrences:z.array(dayOccurrence).max(100),complete:z.boolean()})

export type GoogleSeriesDiscovery=z.infer<typeof googleSeriesDiscoveryResponse>
export type GoogleSeries=GoogleSeriesDiscovery['series'][number]
