import {z} from 'zod'

export const agendaAnalyticsCadence = z.enum(['month','quarter','year'])
const analyticsYear = z.number().int().min(2000).max(2099)
export const agendaAnalyticsQuery = z.strictObject({
  year:z.string().regex(/^20[0-9]{2}$/).transform(Number).pipe(analyticsYear),
  cadence:agendaAnalyticsCadence,
})

export const agendaAnalyticsResponse = z.strictObject({
  metric:z.literal('active_office_agenda_starts'),
  coverage:z.literal('all_matching_current_rows'),
  timezone:z.literal('Asia/Jakarta'),
  year:analyticsYear,
  cadence:agendaAnalyticsCadence,
  periods:z.array(z.strictObject({
    key:z.string(),
    from:z.iso.date(),
    toExclusive:z.iso.date(),
    count:z.number().int().nonnegative(),
  })).min(1).max(12),
})

export type AgendaAnalyticsQuery = z.infer<typeof agendaAnalyticsQuery>
export type AgendaAnalyticsResponse = z.infer<typeof agendaAnalyticsResponse>
export const agendaAnalyticsPath = (workspace:string) =>
  `/api/v1/workspaces/${encodeURIComponent(workspace)}/analytics/agenda`
