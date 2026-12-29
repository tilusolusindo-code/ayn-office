import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import {canonicalJson,sha256Hex,validateSyntheticGeometry} from './geometry-validation'
import {gisGeometryResponse} from '../../../../packages/contracts/src/gis-geometry'

type Db=QueryClient & TransactionClient
type PayloadRow={
  payload:unknown;canonical_sha256:string;canonical_bytes:number;feature_count:number;vertex_count:number;
  validator_version:string;source_release:string;crs:string;attribution_text:string;license_identifier:string;
  license_url:string;reuse_status:'permission_granted'|'open_license_verified';producer_name_snapshot:string;
  steward_name_snapshot:string;source_portal_snapshot:string;source_artifact_url:string;
}
const validatorVersion='ayn-geojson-polygon-v1'
const maxBytes=5*1024*1024

export class GisGeometryError extends Error {
  constructor(readonly code:'invalid_geometry'|'not_found'|'conflict'|'unavailable'){super(code)}
}
function response(row:PayloadRow,workspaceId:string,datasetId:string,versionId:string) {
  let canonical:string
  try {canonical=canonicalJson(row.payload)} catch {throw new GisGeometryError('unavailable')}
  const bytes=new TextEncoder().encode(canonical).byteLength
  if(bytes!==row.canonical_bytes||bytes>maxBytes)throw new GisGeometryError('unavailable')
  const body=gisGeometryResponse.parse({
    workspaceId,datasetId,versionId,format:'GeoJSON',crs:row.crs,payload:row.payload,
    integrity:{verified:true,sha256:row.canonical_sha256,canonicalBytes:bytes,
      featureCount:row.feature_count,vertexCount:row.vertex_count,validatorVersion:row.validator_version},
    provenance:{sourceRelease:row.source_release,producer:row.producer_name_snapshot,
      steward:row.steward_name_snapshot,sourcePortal:row.source_portal_snapshot,
      sourceArtifactUrl:row.source_artifact_url,licenseIdentifier:row.license_identifier,
      licenseUrl:row.license_url,reuseStatus:row.reuse_status,attribution:row.attribution_text},
  });
  // Bound the complete HTTP representation, not only the canonical GeoJSON.
  if(new TextEncoder().encode(JSON.stringify(body)).byteLength>maxBytes)
    throw new GisGeometryError('unavailable');
  return {canonical,bytes,body}
}
export function postgresGisGeometry(db:Db) {
  return {
    async ingest(input:{workspaceId:string;datasetId:string;versionId:string;payload:unknown}) {
      const checked=await validateSyntheticGeometry(input.payload,'EPSG:4326')
      if(!checked.ok)throw new GisGeometryError('invalid_geometry')
      if(new TextEncoder().encode(checked.canonical).byteLength>maxBytes)throw new GisGeometryError('invalid_geometry')
      try {
        const {rows}=await db.query<{result:string}>(`SELECT ayn_office.gis_store_geometry_payload(
          $1,$2::uuid,$3::uuid,$4::text::jsonb,$5,$6,$7,$8,$9,$10
        ) AS result`,[input.workspaceId,input.datasetId,input.versionId,JSON.stringify(input.payload),
          checked.canonical,checked.featureCount,checked.vertexCount,checked.sha256,
          new TextEncoder().encode(checked.canonical).byteLength,validatorVersion])
        const result=rows[0]?.result
        if(result!=='stored'&&result!=='replayed')throw new GisGeometryError('unavailable')
        return {status:result,integrity:{sha256:checked.sha256,canonicalBytes:new TextEncoder().encode(checked.canonical).byteLength,
          featureCount:checked.featureCount,vertexCount:checked.vertexCount,validatorVersion}}
      } catch(error) {
        if(error instanceof GisGeometryError)throw error
        const code=error&&typeof error==='object'&&'code' in error?String(error.code):''
        if(code==='42501')throw new GisGeometryError('not_found')
        if(code==='23505')throw new GisGeometryError('conflict')
        if(code==='22023')throw new GisGeometryError('invalid_geometry')
        throw error
      }
    },
    async read(input:{workspaceId:string;mandateId:string;datasetId:string;versionId:string}) {
      // Keep the workspace FOR SHARE lock acquired inside the SQL authorization
      // function until canonicalization, checksum verification, and response
      // contract validation have all completed. A concurrent revoke therefore
      // cannot commit in the middle of the read-validation operation.
      return db.transaction(async tx=>{
        const {rows}=await tx.query<PayloadRow>(`SELECT * FROM ayn_office.gis_read_geometry_payload(
          $1,$2,$3::uuid,$4::uuid
        )`,[input.workspaceId,input.mandateId,input.datasetId,input.versionId])
        const row=rows[0]
        if(!row)throw new GisGeometryError('not_found')
        const result=response(row,input.workspaceId,input.datasetId,input.versionId)
        if(await sha256Hex(result.canonical)!==row.canonical_sha256)throw new GisGeometryError('unavailable')
        const checked=await validateSyntheticGeometry(row.payload,row.crs)
        if(!checked.ok||checked.sha256!==row.canonical_sha256||
          checked.featureCount!==row.feature_count||checked.vertexCount!==row.vertex_count)
          throw new GisGeometryError('unavailable')
        return result.body
      })
    },
  }
}
