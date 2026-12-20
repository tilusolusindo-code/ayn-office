import {z} from 'zod'
import {executiveSnapshotResponse,executiveSnapshotStatusPath} from './executive-snapshot'

// Separate on-demand fixture diagnosis; it is not proof that a scheduled job ran.
export const executiveSnapshotSourceDiagnosis=executiveSnapshotResponse.pick({businessDate:true,metricVersion:true,timezone:true,synthetic:true}).extend({
  observedAt:z.iso.datetime({precision:3}),
  reason:z.enum(['not_due','waiting_for_manifest','waiting_for_source','invalid_manifest','ready_not_captured','already_captured']),
})
export const executiveSnapshotSourcePath=(workspace:string)=>executiveSnapshotStatusPath(workspace)+'/source'
