import {z} from 'zod'
import {catalogGisPath,catalogGisQuery,catalogGisResponse} from './catalog-gis'

export const catalogObservationId=z.uuid()
export const catalogObservationCommand=catalogGisQuery.safeExtend({observationId:catalogObservationId})
export const catalogObservationResponse=catalogGisResponse.safeExtend({
  observationId:catalogObservationId,capturedAt:z.iso.datetime({precision:3}),
  provenance:z.literal('captured_current_rows'),
  historicalReplay:z.literal(false),
})
export const catalogObservationReceipt=z.strictObject({
  status:z.enum(['recorded','replayed']),observation:catalogObservationResponse,
})
export const catalogObservationsPath=(workspace:string,mandate:string)=>
  catalogGisPath(workspace,mandate).replace(/\/catalog-activity$/,'/catalog-observations')
