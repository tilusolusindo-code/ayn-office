import {z} from 'zod'
import {delegationId} from './delegation'

const day=z.iso.date().refine(value=>value.slice(0,4)!=='0000')
const shape={title:z.string().min(1).max(160),startDate:day,endDateExclusive:day}
export const googleDayCandidate=z.strictObject({id:z.uuid(),revision:z.uuid(),...shape})
  .refine(row=>row.startDate<row.endDateExclusive)
export const googleDayEntry=z.strictObject({id:z.uuid(),...shape}).refine(row=>row.startDate<row.endDateExclusive)
export const googleDayCandidateQuery=z.strictObject({mandateId:delegationId})
export const googleDayImportCommand=z.strictObject({
  mandateId:delegationId,candidateId:z.uuid(),revision:z.uuid(),consent:z.literal(true),
})
export const googleDayOfficeQuery=z.strictObject({mandateId:delegationId,startDate:day,endDateExclusive:day})
  .refine(({startDate,endDateExclusive})=>startDate<endDateExclusive
    && Date.parse(endDateExclusive)-Date.parse(startDate)<=31*86_400_000)
export const googleDayCandidatePage=z.strictObject({
  entries:z.array(googleDayCandidate).max(40),truncated:z.boolean(),
})
export const googleDayOfficePage=z.strictObject({
  entries:z.array(googleDayEntry).max(50),truncated:z.boolean(),
})
