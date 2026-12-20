import {z} from 'zod'

const day=z.iso.date().refine(v=>v>='2000-01-01'&&v<'2100-01-01')
const instant=z.iso.datetime({precision:3})
const version=z.string().regex(/^v[1-9][0-9]{0,5}$/)
const metric=z.literal('active_office_agenda_starts')
const provenance=z.string().regex(/^fixture-[a-z0-9-]{1,60}$/)

export const executiveSnapshotQuery=z.strictObject({date:day,metricVersion:version})
export type ExecutiveSnapshotQuery=z.infer<typeof executiveSnapshotQuery>

const context={
  businessDate:day,metricVersion:version,timezone:z.literal('Asia/Jakarta'),synthetic:z.literal(true),
}
const baseStatus={
  ...context,checkedAt:instant,captureDueAt:instant,publishDueAt:instant,
  previousReportDate:day.nullable(),
}
export const executiveSnapshotStatus=z.discriminatedUnion('state',[
  z.strictObject({...baseStatus,state:z.literal('not_due')}),
  z.strictObject({...baseStatus,state:z.literal('waiting_for_snapshot')}),
  z.strictObject({...baseStatus,state:z.literal('waiting_for_publication')}),
  z.strictObject({...baseStatus,state:z.literal('published'),publishedAt:instant}),
])
export const executiveSnapshotResponse=z.strictObject({
  ...context,metric,sourceRevision:provenance,publishedAt:instant,
  dataWindow:z.strictObject({from:instant,toExclusive:instant}),
  count:z.number().int().nonnegative(),
})
export type ExecutiveSnapshotResponse=z.infer<typeof executiveSnapshotResponse>
export type ExecutiveSnapshotStatus=z.infer<typeof executiveSnapshotStatus>
export const executiveSnapshotPath=(workspace:string)=>
  `/api/v1/workspaces/${encodeURIComponent(workspace)}/analytics/executive-snapshot`
export const executiveSnapshotStatusPath=(workspace:string)=>executiveSnapshotPath(workspace)+'/status'
