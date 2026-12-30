import {z} from 'zod'

export const gisRegistryDecisionStatus=z.enum([
  'submitted',
  'returned',
  'approved_for_uat',
  'rejected',
])

export const gisRegistryReuseStatus=z.enum([
  'unknown',
  'permission_required',
  'permission_requested',
  'permission_granted',
  'open_license_verified',
  'prohibited',
])

export const gisRegistryOperation=z.enum([
  'view_service',
  'query_service',
  'download',
  'store_copy',
  'transform',
  'redistribute',
  'commercial_use',
])

export const gisRegistryVersion=z.strictObject({
  versionId:z.string().uuid(),
  sourceRelease:z.string().min(1).max(120),
  sourcePublishedAt:z.string().nullable(),
  licenseIdentifier:z.string().min(1).max(180),
  licenseUrl:z.string().url(),
  reuseStatus:gisRegistryReuseStatus,
  permittedOperations:z.array(gisRegistryOperation),
  intendedOperations:z.array(gisRegistryOperation),
  attributionText:z.string().min(1).max(1000),
  validFrom:z.string().min(1),
  validUntil:z.string().nullable(),
  crs:z.string().min(1).max(80),
  geometryFormat:z.enum(['GeoJSON','GPKG','Shapefile','other_reviewed']),
  featureCount:z.number().int().nonnegative().nullable(),
  latestDecision:gisRegistryDecisionStatus.nullable(),
  canReadGeometry:z.boolean(),
  createdAt:z.string().min(1),
})

export const gisRegistryDataset=z.strictObject({
  datasetId:z.string().uuid(),
  datasetKind:z.enum(['administrative_boundary','electoral_district_boundary']),
  producerName:z.string().min(1).max(180),
  stewardName:z.string().min(1).max(180),
  sourcePortal:z.string().min(1).max(180),
  sourceItemId:z.string().min(1).max(240),
  jurisdictionCode:z.literal('ID-JK'),
  title:z.string().min(1).max(180),
  sourceUrl:z.string().url(),
  archived:z.boolean(),
  createdAt:z.string().min(1),
  versions:z.array(gisRegistryVersion).max(200),
})

export const gisRegistryResponse=z.strictObject({
  workspaceId:z.string().min(1).max(128),
  truncated:z.boolean(),
  datasets:z.array(gisRegistryDataset).max(200),
})

export type GisRegistryResponse=z.infer<typeof gisRegistryResponse>

const registryText=(max:number)=>z.string().trim().min(1).max(max)
const registryHttpsUrl=z.string().max(2000).url().refine(value=>value.startsWith('https://'),'https required')

/** Owner commands (slice 1). Unknown fields are rejected; no geometry, evidence or license claims here. */
export const gisCreateDatasetRequest=z.strictObject({
  datasetId:z.string().uuid(),
  datasetKind:z.enum(['administrative_boundary','electoral_district_boundary']),
  producerName:registryText(180),
  stewardName:registryText(180),
  sourcePortal:registryText(180),
  sourceItemId:registryText(240),
  title:registryText(180),
  sourceUrl:registryHttpsUrl,
})
export const gisCreateDatasetResponse=z.strictObject({
  result:z.enum(['created','replayed']),datasetId:z.string().uuid(),
})
export const gisArchiveDatasetRequest=z.strictObject({
  requestId:z.string().uuid(),reasonCode:registryText(80),
})
export const gisArchiveDatasetResponse=z.strictObject({
  result:z.enum(['archived','replayed']),decisionId:z.string().uuid(),
})
