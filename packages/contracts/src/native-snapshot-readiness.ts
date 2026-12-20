import {z} from 'zod'

const date=z.iso.date().refine(v=>v>='2000-01-01'&&v<'2100-01-01')
const instant=z.iso.datetime({precision:3})
export const nativeSnapshotReadinessQuery=z.strictObject({
  date,mandateId:z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
})
export const nativeSnapshotReadinessResponse=z.strictObject({
  businessDate:date,timezone:z.literal('Asia/Jakarta'),scope:z.literal('current_native_office_agenda_only'),
  window:z.strictObject({from:instant,toExclusive:instant}),
  checkedAt:instant,captureDueAt:instant,publicationDueAt:instant,
  phase:z.enum(['before_capture','capture_due','publication_due']),
  status:z.enum(['not_due','timestamps_inconsistent','post_cutoff_change_observed','source_attestation_missing']),
  historicalPayloadAvailable:z.literal(false),publicationAvailable:z.literal(false),
  missingEvidence:z.tuple([
    z.literal('authoritative_source_completeness'),z.literal('prior_agenda_state_at_cutoff'),z.literal('validated_snapshot_and_publication_receipt'),
  ]),
})
export type NativeSnapshotReadinessResponse=z.infer<typeof nativeSnapshotReadinessResponse>
export const nativeSnapshotReadinessPath=(workspaceId:string,mandateId:string,date:string)=>
  `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/analytics/native-snapshot-readiness?${new URLSearchParams({mandateId,date})}`
