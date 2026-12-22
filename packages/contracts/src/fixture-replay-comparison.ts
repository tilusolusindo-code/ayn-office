import type {z} from 'zod'
import type {versionedGisReplayResponse} from './versioned-gis-fixture'

export type ReplayReceipt=z.infer<typeof versionedGisReplayResponse>
export type ReplayAxis='period'|'geography'
type Projection='before'|'after'
export type ReplaySide={receipt:ReplayReceipt;projection:Projection;areaId:string}
export type ActivityMetric='office_agenda'|'pora'

function monthWidth({from,toExclusive}:ReplayReceipt['payload']['period']) {
  if(!from.endsWith('-01')||!toExclusive.endsWith('-01'))return 0
  const a=new Date(from),b=new Date(toExclusive)
  const months=(b.getUTCFullYear()-a.getUTCFullYear())*12+b.getUTCMonth()-a.getUTCMonth()
  return (months===1||months===3||months===12)&&a.getUTCMonth()%months===0?months:0
}

function sample({receipt,projection,areaId}:ReplaySide,metric:ActivityMetric) {
  const p=receipt.payload
  const {boundary,byArea,mapped,total,unmatched}=p[projection]
  return {
    value:byArea.find(area=>area.areaId===areaId)?.counts[metric],areaId,boundary,
    release:p.provenance[projection],period:p.period,source:p.source,factsCutoff:p.factsCutoff,
    recordedTotal:total,mappedTotal:mapped,unmatched,requestId:receipt.requestId,
  }
}

/** Only existing organizational receipt aggregates; no election layers, guessed zeros, or coverage attestation. */
export function compareFixtureReplay(axis:ReplayAxis,metric:ActivityMetric,left:ReplaySide,right:ReplaySide) {
  const a=sample(left,metric),b=sample(right,metric)
  const check=(reason:'source'|'boundary'|'period'|'area')=>({kind:'incomparable',reason} as const)
  if(left.receipt.payload.definition!==right.receipt.payload.definition||
    a.source.datasetId!==b.source.datasetId||a.source.datasetVersion!==b.source.datasetVersion||a.factsCutoff!==b.factsCutoff)
    return check('source')
  if(a.boundary.datasetId!==b.boundary.datasetId||a.boundary.boundaryVersion!==b.boundary.boundaryVersion||
    a.release.release.releaseId!==b.release.release.releaseId||
    a.release.checksumSha256!==b.release.checksumSha256)return check('boundary')
  if(axis==='geography') {
    if(a.period.from!==b.period.from||a.period.toExclusive!==b.period.toExclusive)return check('period')
    if(a.areaId===b.areaId)return check('area')
  } else {
    if(a.areaId!==b.areaId)return check('area')
    const width=monthWidth(a.period)
    if(!width||width!==monthWidth(b.period)||
      (a.period.from<b.period.toExclusive&&b.period.from<a.period.toExclusive))return check('period')
  }
  // A result collected before the end of its WIB period is not a complete comparison window.
  const closes=(period:ReplayReceipt['payload']['period'])=>Date.parse(period.toExclusive+'T00:00:00+07:00')
  if(Date.parse(a.factsCutoff)<Math.max(closes(a.period),closes(b.period))||a.value===undefined||b.value===undefined)
    return {kind:'unavailable' as const}
  return {kind:'comparable' as const,a,b,delta:b.value-a.value}
}
