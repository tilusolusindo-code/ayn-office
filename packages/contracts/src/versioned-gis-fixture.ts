import {z} from 'zod'

export const versionedGisFixtureId=z.string().regex(/^fixture-[a-z0-9-]{1,60}$/)
export const versionedGisChecksum=z.string().regex(/^[a-f0-9]{64}$/)
const id=z.string().regex(/^[a-z0-9][a-z0-9._-]{0,95}$/)
const instant=z.iso.datetime({precision:3})
const count=z.int().min(0)
const date=z.iso.date()
const period=z.strictObject({from:date,toExclusive:date}).refine(({from,toExclusive})=>from<toExclusive)
const boundary=z.strictObject({
  datasetId:versionedGisFixtureId,boundaryVersion:versionedGisFixtureId,
  status:z.enum(['temporary','official_fixture']),crs:z.literal('EPSG:4326'),validFrom:date,validUntil:date.nullable(),
})
const release=z.strictObject({
  origin:z.literal('synthetic_fixture'),releaseId:id,releasedOn:date,attribution:z.string().min(1).max(240),
  usage:z.literal('fixture_only'),
})
const provenance=z.strictObject({release,checksumSha256:versionedGisChecksum})
const boundaryDescription=z.strictObject({
  boundary,provenance,step:z.enum(['published','archived']),official:z.literal(false),areaIds:z.array(id).min(1).max(64),
})
export const versionedGisPairQuery=z.strictObject({
  beforeDataset:versionedGisFixtureId,beforeVersion:versionedGisFixtureId,
  afterDataset:versionedGisFixtureId,afterVersion:versionedGisFixtureId,
  includeAreaDelta:z.literal('yes').optional(),
}).refine(o=>(o.beforeDataset!==o.afterDataset||o.beforeVersion!==o.afterVersion)&&
  (!o.includeAreaDelta||o.beforeDataset===o.afterDataset))
export function versionedGisAreaDelta(beforeAreaIds:readonly string[],afterAreaIds:readonly string[]) {
  const before=new Set(beforeAreaIds)
  const after=new Set(afterAreaIds)
  return {
    addedAreaIds:[...after].filter(id=>!before.has(id)).sort(),
    removedAreaIds:[...before].filter(id=>!after.has(id)).sort(),
  }
}
export const versionedGisPairResponse=z.strictObject({
  synthetic:z.literal(true),before:boundaryDescription,after:boundaryDescription,
  areaDelta:z.strictObject({addedAreaIds:z.array(id).max(64),removedAreaIds:z.array(id).max(64)}).optional(),
}).refine(({before,after,areaDelta})=>{
  if(!areaDelta)return true
  if(before.boundary.datasetId!==after.boundary.datasetId)return false
  const expected=versionedGisAreaDelta(before.areaIds,after.areaIds)
  return (['addedAreaIds','removedAreaIds'] as const).every(key=>expected[key].length===areaDelta[key].length&&
    expected[key].every((area,index)=>area===areaDelta[key][index]))
})
const projection=z.strictObject({
  boundary,total:count,mapped:count,
  byArea:z.array(z.strictObject({
    areaId:id,counts:z.strictObject({pora:count,office_agenda:count,campaign:count}),
  })).min(1).max(64),
  unmatched:z.strictObject({missing:count,outside:count,edge:count,overlap:count}),
}).refine(({byArea,mapped,total,unmatched})=>
  new Set(byArea.map(area=>area.areaId)).size===byArea.length&&
  byArea.reduce((n,area)=>n+Object.values(area.counts).reduce((sum,c)=>sum+c,0),0)===mapped&&
  mapped+Object.values(unmatched).reduce((n,c)=>n+c,0)===total)
export const versionedGisReplayDefinition='fixture-activity-boundary-replay-v1' as const
export const versionedGisReplayResponse=z.strictObject({
  requestId:versionedGisChecksum,processedAt:instant,
  payload:z.strictObject({
    synthetic:z.literal(true),kind:z.literal('recorded_activity'),period,timezone:z.literal('Asia/Jakarta'),
    source:z.strictObject({datasetId:id,datasetVersion:id}),factsCutoff:instant,
    definition:z.literal(versionedGisReplayDefinition),
    before:projection,after:projection,provenance:z.strictObject({before:provenance,after:provenance}),
    addedAreaIds:z.array(id).max(64),removedAreaIds:z.array(id).max(64),
    changed:z.strictObject({movedBetweenAreas:count,gainedArea:count,lostArea:count,unmappedReasonChanged:count}),
  }),
}).refine(({payload:{before,after,addedAreaIds,removedAreaIds,changed}})=>{
  const expected=versionedGisAreaDelta(before.byArea.map(area=>area.areaId),after.byArea.map(area=>area.areaId))
  return before.total===after.total&&
    (['addedAreaIds','removedAreaIds'] as const).every((key,index)=>{
      const actual=index===0?addedAreaIds:removedAreaIds
      return actual.length===expected[key].length&&actual.every((area,i)=>area===expected[key][i])
    })&&
    before.mapped+changed.gainedArea===after.mapped+changed.lostArea&&
    changed.movedBetweenAreas+changed.lostArea<=before.mapped&&
    changed.movedBetweenAreas+changed.gainedArea<=after.mapped&&
    changed.unmappedReasonChanged<=Math.min(before.total-before.mapped,after.total-after.mapped)
})
type ReplayPayload=z.infer<typeof versionedGisReplayResponse>['payload']
/** A deterministic receipt identity, not a signature or proof of source custody. */
export async function versionedGisReplayRequestId(workspaceId:string,payload:ReplayPayload) {
  const {definition,period,factsCutoff,before,after,provenance}=payload
  const {datasetId:beforeDataset,boundaryVersion:beforeVersion}=before.boundary
  const {datasetId:afterDataset,boundaryVersion:afterVersion}=after.boundary
  const key=[workspaceId,definition,period.from,period.toExclusive,factsCutoff,
    [beforeDataset,beforeVersion,provenance.before.checksumSha256],
    [afterDataset,afterVersion,provenance.after.checksumSha256]]
  const checksum=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(key)))
  return Array.from(new Uint8Array(checksum),byte=>byte.toString(16).padStart(2,'0')).join('')
}
export const versionedGisAggregateLayer=z.enum(['registered_electors','polling_places','population'])
const screenedCell=z.discriminatedUnion('state',[
  z.strictObject({areaId:id,state:z.literal('provided'),count:z.int().min(10).max(1_000_000_000)}),
  z.strictObject({areaId:id,state:z.literal('suppressed'),count:z.null()}),
  z.strictObject({areaId:id,state:z.literal('not_supplied'),count:z.null()}),
])
const aggregateDescription=z.strictObject({
  synthetic:z.literal(true),official:z.literal(false),kind:z.literal('separate_area_aggregate'),period,
  timezone:z.literal('Asia/Jakarta'),layer:versionedGisAggregateLayer,releaseId:versionedGisFixtureId,
  coverage:z.enum(['all_boundary_areas','partial']),unit:z.enum(['places','people_count']),
  policy:z.literal('fixture-suppress-below-10'),
  source:z.strictObject({
    origin:z.literal('synthetic_fixture'),usage:z.literal('fixture_only'),dataset:versionedGisFixtureId,
    edition:versionedGisFixtureId,publishedOn:date,attribution:versionedGisFixtureId,
  }),
  boundary:z.strictObject({datasetId:versionedGisFixtureId,versionId:versionedGisFixtureId,checksumSha256:versionedGisChecksum}),
})
export const versionedGisAggregateIndex=z.strictObject({
  synthetic:z.literal(true),official:z.literal(false),layer:versionedGisAggregateLayer,
  releases:z.array(aggregateDescription).max(16),more:z.boolean(),
}).refine(({layer,releases})=>new Set(releases.map(item=>item.releaseId)).size===releases.length&&
  releases.every(item=>item.layer===layer&&item.unit===(layer==='polling_places'?'places':'people_count')))
export const versionedGisAggregateResponse=aggregateDescription.extend({
  cells:z.array(screenedCell).min(1).max(64),
}).refine(({cells,coverage,layer,unit})=>
  new Set(cells.map(cell=>cell.areaId)).size===cells.length&&
  (coverage==='partial')===cells.some(cell=>cell.state==='not_supplied')&&
  unit===(layer==='polling_places'?'places':'people_count'))
const fixtureListedBoundary=z.strictObject({
  datasetId:versionedGisFixtureId,versionId:versionedGisFixtureId,step:z.enum(['published','archived']),
})
const fixtureListedReplay=z.strictObject({
  requestId:versionedGisChecksum,period,processedAt:instant,
})
export const versionedGisFixtureIndex=z.strictObject({
  synthetic:z.literal(true),official:z.literal(false),timezone:z.literal('Asia/Jakarta'),
  boundaries:z.array(fixtureListedBoundary).max(16),moreBoundaries:z.boolean(),
  replays:z.array(fixtureListedReplay).max(16),moreReplays:z.boolean(),
})
export const versionedGisPath=(mandate:string,workspace:string)=>
  '/api/v1/workspaces/'+encodeURIComponent(workspace)+'/gis/fixture/'+encodeURIComponent(mandate)
