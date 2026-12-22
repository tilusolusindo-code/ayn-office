import {z} from 'zod'

const ids=['agenda','tasks','pora','campaign','finance','secretariat'] as const
const day=z.iso.date().refine(v=>v>='2000-01-01'&&v<'2100-01-01')
const duration=(from:string,end:string)=>(Date.parse(end)-Date.parse(from))/86_400_000
export const operationalKpiQuery=z.strictObject({
  mandateId:z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),from:day,toExclusive:day,
}).refine(q=>duration(q.from,q.toExclusive)>0&&duration(q.from,q.toExclusive)<=31)
export type OperationalKpiQuery=z.infer<typeof operationalKpiQuery>
const info={
  id:z.enum(ids),
  definition:z.string().regex(/^[a-z_]+_v1$/),source:z.string().regex(/^[a-z_]+$/),
}
const metric=z.discriminatedUnion('state',[
  z.strictObject({...info,state:z.literal('observed'),value:z.int().nonnegative(),
    coverage:z.literal('all_current_matching_rows_visible_to_mandate')}),
  z.strictObject({...info,state:z.enum(['unavailable','restricted']),value:z.null(),
    coverage:z.literal('not_measured')}),
])
const common={
  timezone:z.literal('Asia/Jakarta'),observedAt:z.iso.datetime(),from:day,toExclusive:day,
  history:z.literal('not_attested_and_no_snapshot'),rollup:z.literal('independent_counts_do_not_sum'),
} as const
export const operationalKpiResponse=z.strictObject({...common,
  mandateScope:z.literal('office_workspace_with_source_permissions'),metrics:z.array(metric).length(6),
}).refine(r=>r.metrics.every((m,i)=>m.id===ids[i])&&duration(r.from,r.toExclusive)>0&&duration(r.from,r.toExclusive)<=31)

export const divisionOperationalKpiResponse=z.strictObject({...common,
  mandateScope:z.literal('selected_event_division_task_assignments'),metrics:z.tuple([metric]),
}).refine(r=>r.metrics[0].id==='tasks'&&duration(r.from,r.toExclusive)>0&&duration(r.from,r.toExclusive)<=31)
export const operationalKpiPath=(workspace:string,q:OperationalKpiQuery)=>
  '/api/v1/workspaces/'+encodeURIComponent(workspace)+'/analytics/operational-kpis?'+new URLSearchParams(q)
