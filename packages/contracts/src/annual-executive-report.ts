import {z} from 'zod'

// Closing the last WIB day requires the next year's first rehearsal business date.
const year=z.number().int().min(2000).max(2098)
const periodDate=z.iso.date()
const instant=z.iso.datetime({precision:3})
const metricVersion=z.string().regex(/^v[1-9][0-9]{0,5}$/)
const nonnegative=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const dayCount=z.number().int().min(0).max(366)
export const annualExecutiveReportQuery=z.strictObject({
  year:z.string().regex(/^20[0-9]{2}$/).transform(Number).pipe(year),metricVersion,
})
export type AnnualExecutiveReportQuery=z.infer<typeof annualExecutiveReportQuery>

const bucket=z.strictObject({
  from:periodDate,toExclusive:periodDate,expectedDays:dayCount,publishedDays:dayCount,count:nonnegative.nullable(),
})
const source=z.strictObject({
  businessDate:periodDate,revision:z.string().regex(/^fixture-[a-z0-9-]{1,60}$/),
  capturedAt:instant,publishedAt:instant,completedThrough:instant,count:nonnegative,
})
export const annualExecutiveReportResponse=z.strictObject({
  synthetic:z.literal(true),reportKind:z.literal('annual_agenda_preview'),
  timezone:z.literal('Asia/Jakarta'),year,metricVersion,asOf:instant,
  state:z.enum(['no_publications','incomplete','ready_for_review']),
  metric:z.literal('active_office_agenda_starts'),
  annual:bucket,quarters:z.array(bucket).length(4),months:z.array(bucket).length(12),publications:z.array(source).max(366),
  limitations:z.tuple([
    z.literal('synthetic_office_agenda_only'),z.literal('closed_daily_publications_only'),
    z.literal('not_a_reviewed_or_final_report'),
  ]),
})
export type AnnualExecutiveReportResponse=z.infer<typeof annualExecutiveReportResponse>
export const annualExecutiveReportPath=(workspace:string)=>
  `/api/v1/workspaces/${encodeURIComponent(workspace)}/analytics/annual-executive-report`
