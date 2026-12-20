import {z} from 'zod'
import {poraLocationId} from './pora-gis'

const date=z.iso.date().refine(value=>/^20[0-9]{2}-/.test(value))
const count=z.int().min(0)
export const catalogGisQuery=z.strictObject({from:date,toExclusive:date}).refine(({from,toExclusive})=>{
  const days=(Date.parse(toExclusive)-Date.parse(from))/86_400_000
  return days>=1&&days<=32
})
export const catalogGisResponse=z.strictObject({
  metric:z.literal('catalog_activity_starts'),locationCatalog:z.literal('synthetic'),
  coverage:z.literal('current_rows_with_catalog_location'),timezone:z.literal('Asia/Jakarta'),
  period:catalogGisQuery,workspaceId:z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  cells:z.array(z.strictObject({catalogId:poraLocationId,poraEvents:count,officeAgenda:count})).length(3)
    .refine(cells=>new Set(cells.map(c=>c.catalogId)).size===cells.length),
})
export const catalogGisPath=(workspace:string,mandate:string)=>
  '/api/v1/workspaces/'+encodeURIComponent(workspace)+'/gis/'+encodeURIComponent(mandate)+'/catalog-activity'
