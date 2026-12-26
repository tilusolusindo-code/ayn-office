import {z} from 'zod'

export const gisGeometryId=z.string().uuid()
export const gisGeometryQuery=z.strictObject({format:z.literal('geojson').optional()})
export const gisGeometryFeatureCollection=z.object({
  type:z.literal('FeatureCollection'),
  features:z.array(z.unknown()).min(1).max(500),
}).passthrough()
export const gisGeometryResponse=z.strictObject({
  workspaceId:z.string().min(1).max(128),
  datasetId:gisGeometryId,
  versionId:gisGeometryId,
  format:z.literal('GeoJSON'),
  crs:z.literal('EPSG:4326'),
  payload:gisGeometryFeatureCollection,
  integrity:z.strictObject({
    verified:z.literal(true),
    sha256:z.string().regex(/^[0-9a-f]{64}$/),
    canonicalBytes:z.number().int().positive().max(5242880),
    featureCount:z.number().int().min(1).max(500),
    vertexCount:z.number().int().min(1).max(20000),
    validatorVersion:z.string().min(1).max(80),
  }),
  provenance:z.strictObject({
    sourceRelease:z.string(),
    producer:z.string(),
    steward:z.string(),
    sourcePortal:z.string(),
    sourceArtifactUrl:z.string().url(),
    licenseIdentifier:z.string(),
    licenseUrl:z.string().url(),
    reuseStatus:z.enum(['permission_granted','open_license_verified']),
    attribution:z.string(),
  }),
})
