import {z} from 'zod'
import {agendaAnalyticsCadence} from './agenda-analytics'

const fixtureKey=z.string().regex(/^fixture-[a-z0-9-]{1,60}$/)
const version=z.string().regex(/^v[1-9][0-9]{0,5}$/)
const day=z.iso.date().refine(v=>v>='2000-01-01'&&v<='2100-01-01')
const cadenceMonths={month:1,quarter:3,year:12} as const
const period=z.strictObject({
  cadence:agendaAnalyticsCadence,timezone:z.literal('Asia/Jakarta'),from:day,toExclusive:day,
})
const unit=z.enum(['count','basis_points'])
const sample=z.strictObject({
  scope:z.strictObject({workspaceId:fixtureKey,populationId:fixtureKey,version}),
  metric:z.strictObject({
    family:z.literal('organizational_performance'),id:fixtureKey,definitionVersion:version,unit,
  }),
  period,
  boundary:z.strictObject({
    datasetId:fixtureKey,version,checksumSha256:z.string().regex(/^[0-9a-f]{64}$/),areaId:fixtureKey.nullable(),
  }),
  coverage:z.strictObject({
    methodVersion:version,sourceRevision:fixtureKey,verifiedThrough:day.nullable(),
    status:z.enum(['complete','partial','unavailable']),
  }),
  value:z.number().int().nonnegative().nullable(),
})
const input=z.strictObject({
  synthetic:z.literal(true),axis:z.enum(['period','geography']),baseline:sample,comparison:sample,
})

function isCanonicalPeriod(p:z.infer<typeof period>) {
  const year=Number(p.from.slice(0,4))
  const month=Number(p.from.slice(5,7))-1
  const width=cadenceMonths[p.cadence]
  return p.from.endsWith('-01')&&month%width===0&&year<2100&&
    new Date(Date.UTC(year,month+width,1)).toISOString().slice(0,10)===p.toExclusive
}

type Sample=z.infer<typeof sample>
function isUsable(report:Sample):report is Sample&{value:number} {
  const {value,coverage,period}=report
  return value!==null&&coverage.status==='complete'&&coverage.verifiedThrough!==null&&
    coverage.verifiedThrough>=period.toExclusive
}

const status=(reason:'scope_changed'|'metric_changed'|'coverage_changed'|'boundary_changed'|'period_changed'|'area_changed'|'same_period'|'same_area')=>
  ({kind:'incomparable',reason} as const)

/** Compare already-authorized, synthetic aggregates, not raw records or election statistics.
 * Boundary evidence is a reference supplied by a verified caller, not a verification or mandate
 * grant here. Different boundary bases must first be reprojected by an authorized adapter; this
 * helper has no override flag and never uses a matching area label as authorization. */
export function compareFixturePerformance(value:unknown) {
  const parsed=input.safeParse(value)
  if(!parsed.success)return {kind:'unavailable',reason:'invalid_evidence'} as const
  const {axis,baseline:a,comparison:b}=parsed.data
  if(!isCanonicalPeriod(a.period)||!isCanonicalPeriod(b.period))return {kind:'unavailable',reason:'invalid_evidence'} as const
  if(a.scope.workspaceId!==b.scope.workspaceId||a.scope.populationId!==b.scope.populationId||
      a.scope.version!==b.scope.version)return status('scope_changed')
  if(a.metric.id!==b.metric.id||a.metric.definitionVersion!==b.metric.definitionVersion||
      a.metric.unit!==b.metric.unit)return status('metric_changed')
  if(a.coverage.methodVersion!==b.coverage.methodVersion)return status('coverage_changed')
  if(a.boundary.datasetId!==b.boundary.datasetId||a.boundary.version!==b.boundary.version||
      a.boundary.checksumSha256!==b.boundary.checksumSha256)return status('boundary_changed')
  if(a.period.cadence!==b.period.cadence)return status('period_changed')

  if(axis==='period'){
    if(a.boundary.areaId!==b.boundary.areaId)return status('area_changed')
    if(a.period.from===b.period.from)return status('same_period')
  }else{
    if(a.period.from!==b.period.from||a.period.toExclusive!==b.period.toExclusive)return status('period_changed')
    if(a.boundary.areaId===null||b.boundary.areaId===null)return status('area_changed')
    if(a.boundary.areaId===b.boundary.areaId)return status('same_area')
  }

  if(!isUsable(a)||!isUsable(b))return {kind:'unavailable',reason:'incomplete_coverage'} as const
  const {value:baseline,...baselineEvidence}=a
  const {value:comparison,...comparisonEvidence}=b
  // Absolute deltas only: no growth ratio from zero and no daily-rate normalization.
  return {
    kind:'comparable',axis,unit:a.metric.unit,
    baseline,comparison,delta:comparison-baseline,
    evidence:{baseline:baselineEvidence,comparison:comparisonEvidence},
  } as const
}
