import {nativeSnapshotReadinessQuery} from '../../../../packages/contracts/src/native-snapshot-readiness'
import type {NativeSnapshotReadinessResponse} from '../../../../packages/contracts/src/native-snapshot-readiness'
import type {QueryClient} from '../access/postgres-delegation'

const hour=3_600_000
const sql=`WITH authorized AS (
  SELECT a.workspace_id FROM ayn_office.annual_agenda_actor() a
  JOIN ayn_office.identities i ON i.subject=a.subject
  WHERE a.workspace_id=$1 AND i.email=$2
)
SELECT EXISTS (
    SELECT 1 FROM ayn_office.agenda_entries e WHERE e.workspace_id=a.workspace_id AND e.visibility='office'
      AND (e.updated_at<e.created_at OR e.updated_at>$6)
  ) AS inconsistent,
  EXISTS (
    SELECT 1 FROM ayn_office.agenda_entries e WHERE e.workspace_id=a.workspace_id AND e.visibility='office'
      AND e.updated_at>=$5 AND (e.version>1 OR (e.starts_at>=$3 AND e.starts_at<$4))
  ) AS observed_post_cutoff
FROM authorized a`

/** Diagnostic only. Native Agenda has no prior values/complete independent
 * feed and the runtime has no read on its audit table. Current observations
 * must never be republished as historical cutoff facts or as a zero. */
export async function postgresNativeSnapshotReadiness(
  db:QueryClient,workspace:string,identityEmail:string,businessDate:string,checkedAt:number,
):Promise<NativeSnapshotReadinessResponse|null> {
  if(!nativeSnapshotReadinessQuery.shape.date.safeParse(businessDate).success||!Number.isSafeInteger(checkedAt)||
      checkedAt<0||checkedAt>=4102444800000)return null
  const end=Date.parse(businessDate+'T00:00:00+07:00')
  const start=end-24*hour,capture=end+3*hour,publication=end+6*hour
  const {rows:[evidence]}=await db.query<{inconsistent:boolean;observed_post_cutoff:boolean}>(
    sql,[workspace,identityEmail,start,end,capture/1000,Math.floor(checkedAt/1000)],
  )
  if(!evidence)return null

  const phase=checkedAt<capture?'before_capture':checkedAt<publication?'capture_due':'publication_due'
  const status=phase==='before_capture'?'not_due':evidence.inconsistent?'timestamps_inconsistent':
    evidence.observed_post_cutoff?'post_cutoff_change_observed':'source_attestation_missing'
  return {
    businessDate,timezone:'Asia/Jakarta',scope:'current_native_office_agenda_only',
    window:{from:new Date(start).toISOString(),toExclusive:new Date(end).toISOString()},
    checkedAt:new Date(checkedAt).toISOString(),captureDueAt:new Date(capture).toISOString(),
    publicationDueAt:new Date(publication).toISOString(),phase,status,
    historicalPayloadAvailable:false,publicationAvailable:false,
    missingEvidence:['authoritative_source_completeness','prior_agenda_state_at_cutoff','validated_snapshot_and_publication_receipt'],
  }
}
