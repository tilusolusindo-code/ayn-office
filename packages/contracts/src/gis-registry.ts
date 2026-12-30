import {z} from 'zod'
import {delegationId} from './delegation'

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

const registryDate=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value=>!Number.isNaN(Date.parse(value+'T00:00:00Z')),'invalid date')
const registryHash=z.string().regex(/^[0-9a-f]{64}$/)
const uniqueOperations=(items:string[])=>new Set(items).size===items.length

/** Slice 2: a version submission is provenance only. It never carries geometry or marks anything official. */
export const gisSubmitVersionRequest=z.strictObject({
  requestId:z.string().uuid(),
  versionId:z.string().uuid(),
  sourceRelease:registryText(120),
  sourcePublishedAt:registryDate.nullable(),
  sourceArtifactUrl:registryHttpsUrl,
  sourceMetadataUrl:registryHttpsUrl,
  sourceItemIdSnapshot:registryText(240),
  producerNameSnapshot:registryText(180),
  stewardNameSnapshot:registryText(180),
  sourcePortalSnapshot:registryText(180),
  retrievedAt:z.string().datetime({offset:true}),
  metadataCheckedAt:z.string().datetime({offset:true}),
  licenseIdentifier:registryText(180),
  licenseUrl:registryHttpsUrl,
  reuseStatus:gisRegistryReuseStatus,
  permittedOperations:z.array(gisRegistryOperation).max(7).refine(uniqueOperations,'duplicate operation'),
  intendedOperations:z.array(gisRegistryOperation).min(1).max(7).refine(uniqueOperations,'duplicate operation'),
  attributionText:registryText(1000),
  validFrom:registryDate,
  validUntil:registryDate.nullable(),
  crs:registryText(80),
  geometryFormat:z.enum(['GeoJSON','GPKG','Shapefile','other_reviewed']),
  featureCount:z.number().int().nonnegative().max(1_000_000).nullable(),
  artifactSha256:registryHash,
  normalizedSha256:registryHash.nullable(),
  electionYear:z.number().int().min(1950).max(2100).nullable(),
  electoralLevel:z.enum(['DPRD_PROVINSI','DPRD_KAB_KOTA','DPR_RI']).nullable(),
  reasonCode:registryText(80),
}).refine(v=>(v.electionYear===null)===(v.electoralLevel===null),{message:'election year and level go together',path:['electionYear']})
  .refine(v=>v.validUntil===null||v.validUntil>v.validFrom,{message:'validUntil must follow validFrom',path:['validUntil']})
export const gisSubmitVersionResponse=z.strictObject({
  result:z.enum(['submitted','replayed']),decisionId:z.string().uuid(),
})

export const gisRecordEvidenceRequest=z.strictObject({
  requestId:z.string().uuid(),
  evidenceId:registryText(180),
  evidenceKind:z.enum(['license','permission','attribution','checksum','crs','topology','feature_codes','source_metadata']),
  evidenceUri:z.string().max(2000).refine(value=>/^https:\/\/\S+$/.test(value)||/^urn:\S+$/.test(value),'https or urn required'),
  evidenceSha256:registryHash.nullable(),
  notes:z.string().max(1000).nullable(),
})
export const gisRecordEvidenceResponse=z.strictObject({
  result:z.enum(['recorded','replayed']),evidenceId:z.string().min(1).max(180),
})

export const gisRegistryEvidenceKinds=[
  'license','permission','attribution','checksum','crs','topology','feature_codes','source_metadata',
] as const
const decisionEvidenceRefs=z.strictObject({
  license:registryText(180),permission:registryText(180),attribution:registryText(180),checksum:registryText(180),
  crs:registryText(180),topology:registryText(180),feature_codes:registryText(180),source_metadata:registryText(180),
}).partial()

/** Slice 3: a decision only moves a submitted version to a review state. "approved_for_uat" is never an official status. */
export const gisDecideVersionRequest=z.strictObject({
  requestId:z.string().uuid(),
  action:z.enum(['returned','approved_for_uat','rejected']),
  reasonCode:registryText(80),
  evidenceRefs:decisionEvidenceRefs.optional(),
}).superRefine((value,ctx)=>{
  const refs=value.evidenceRefs??{}
  const given=Object.keys(refs).length
  if(value.action==='approved_for_uat') {
    if(given!==gisRegistryEvidenceKinds.length)
      ctx.addIssue({code:'custom',path:['evidenceRefs'],message:'approval needs one evidence reference per kind'})
  } else if(given>0) {
    ctx.addIssue({code:'custom',path:['evidenceRefs'],message:'evidence references are only accepted for approval'})
  }
})
export const gisDecideVersionResponse=z.strictObject({
  result:z.enum(['returned','approved_for_uat','rejected','replayed']),decisionId:z.string().uuid(),
})

/** Slice 4: all-features scope for one mandate and one approved version. Feature allowlists are intentionally not accepted. */
export const gisGrantScopeRequest=z.strictObject({
  eventId:z.string().uuid(),requestId:z.string().uuid(),
  targetMandateId:delegationId,reasonCode:registryText(80),
})
export const gisGrantScopeResponse=z.strictObject({
  result:z.enum(['granted','replayed']),eventId:z.string().uuid(),
})
export const gisRevokeScopeRequest=z.strictObject({
  eventId:z.string().uuid(),requestId:z.string().uuid(),reasonCode:registryText(80),
})
export const gisRevokeScopeResponse=z.strictObject({
  result:z.enum(['revoked','replayed']),eventId:z.string().uuid(),
})
