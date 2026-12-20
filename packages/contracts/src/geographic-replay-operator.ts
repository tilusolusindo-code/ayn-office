import {z} from 'zod'
import {versionedGisChecksum,versionedGisFixtureId,versionedGisPath} from './versioned-gis-fixture'

const date=z.iso.date().refine(value=>/^20[0-9]{2}-/.test(value))
const version=z.strictObject({datasetId:versionedGisFixtureId,versionId:versionedGisFixtureId})
export const geographicReplayRequest=z.strictObject({
  from:date,toExclusive:date,asOf:z.iso.datetime({precision:3}),before:version,after:version,
}).refine(q=>{
  const days=(Date.parse(q.toExclusive)-Date.parse(q.from))/86_400_000
  return days>0&&days<=366*5&&
    (q.before.datasetId!==q.after.datasetId||q.before.versionId!==q.after.versionId)
})
export const geographicReplayRecorded=z.strictObject({
  synthetic:z.literal(true),status:z.enum(['recorded','replayed']),requestId:versionedGisChecksum,
})
export const geographicReplayOperatorPath=(mandate:string,workspace:string)=>versionedGisPath(mandate,workspace)+'/replays'
