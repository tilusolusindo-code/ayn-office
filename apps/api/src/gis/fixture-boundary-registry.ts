import {z} from 'zod'
import {validateGeographicBoundaryProvenance} from '../../../../packages/contracts/src/geographic-boundary-provenance'
import type {AccessIdentity} from '../access/identity'
import type {QueryClient} from '../access/postgres-delegation'

const key=z.string().regex(/^fixture-[a-z0-9-]{1,60}$/)
const versionKey=z.strictObject({datasetId:key,versionId:key})
const selection=z.array(versionKey).min(1).max(16).refine(rows=>
  new Set(rows.map(({datasetId,versionId})=>datasetId+':'+versionId)).size===rows.length)
const phaseNames=['draft','reviewed','published','archived'] as const
const phase=z.enum(['reviewed','published','archived'])
const target=z.strictObject({version:versionKey,step:phase,decisionRef:key})
type Actor={identity:AccessIdentity;idHash:string;mandateId:string;workspaceId:string}
type Validated=Awaited<ReturnType<typeof validateGeographicBoundaryProvenance>>
type Envelope=Pick<Validated,'boundary'|'release'|'checksumSha256'>
type EventRow={seq:number;at_ms:number;actor_mandate_id:string;decision_ref:string|null}
type ReadRow={dataset_id:string;version_id:string;envelope:Envelope;events:EventRow[]}

const verifiedActor=`WITH actor AS (
  SELECT m.workspace_id,m.role,m.id,m.subject
  FROM ayn_office.sessions s JOIN ayn_office.identities i ON i.subject=s.subject
  JOIN ayn_office.active_mandates m ON m.subject=i.subject
  WHERE s.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND m.id=$4 AND m.workspace_id=$5
    AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
    AND m.event_id IS NULL AND m.division_id IS NULL AND m.role IN ('owner','assistant')
)`
const unavailable={status:'not_available'} as const
const invalid={status:'invalid_request'} as const
function bind(actor:Actor) {
  const workspace=key.safeParse(actor.workspaceId)
  if(!workspace.success) return null
  return [actor.idHash,actor.identity.subject,actor.identity.email,actor.mandateId,workspace.data] as const
}

/**
 * Disposable GIS contract rehearsal. A published row is still simulated:
 * it does not activate a boundary, designate an official region, or change
 * a location fact. A caller must already supply a verified Access identity.
 */
export function fixtureBoundaryRegistry(db:QueryClient) {
  return {
    async propose(actor:Actor,input:unknown) {
      const scope=bind(actor)
      if(!scope)return unavailable
      const validated=await validateGeographicBoundaryProvenance(input).catch(()=>null)
      if(!validated)return invalid
      const {boundary,release,checksumSha256}=validated
      if(boundary.workspaceId!==actor.workspaceId)return unavailable
      const version=versionKey.safeParse({datasetId:boundary.datasetId,versionId:boundary.boundaryVersion})
      if(!version.success)return invalid
      const {rows}=await db.query<{seq:number}>(`${verifiedActor}
        INSERT INTO ayn_gis_fixture.boundary_version_events
          (workspace_id,dataset_id,version_id,seq,actor_mandate_id,actor_subject,envelope)
        SELECT a.workspace_id,$6,$7,1,a.id,a.subject,$8::jsonb FROM actor a
        ON CONFLICT DO NOTHING RETURNING seq`,[...scope,version.data.datasetId,version.data.versionId,
        JSON.stringify({boundary,release,checksumSha256})])
      return rows.length?{status:'recorded',step:'draft',official:false} as const:unavailable
    },

    async transition(actor:Actor,input:unknown) {
      const scope=bind(actor)
      if(!scope)return unavailable
      const q=target.safeParse(input)
      if(!q.success)return invalid
      const {version:{datasetId,versionId},step,decisionRef}=q.data
      const seq=phaseNames.indexOf(step)+1
      const {rows}=await db.query<{seq:number}>(`${verifiedActor}
        INSERT INTO ayn_gis_fixture.boundary_version_events
          (workspace_id,dataset_id,version_id,seq,previous_seq,actor_mandate_id,actor_subject,decision_ref)
        SELECT a.workspace_id,$6,$7,$8::smallint,($8::smallint-1)::smallint,a.id,a.subject,$9 FROM actor a
        JOIN ayn_gis_fixture.boundary_version_events previous
          ON previous.workspace_id=a.workspace_id AND previous.dataset_id=$6
          AND previous.version_id=$7 AND previous.seq=$8::smallint-1
        WHERE ($8::smallint=2 AND previous.actor_subject<>a.subject) OR ($8::smallint>2 AND a.role='owner')
        ON CONFLICT DO NOTHING RETURNING seq`,[...scope,datasetId,versionId,seq,decisionRef])
      return rows.length?{status:'recorded',step,official:false} as const:unavailable
    },

    async inspect(actor:Actor,input:unknown) {
      const scope=bind(actor)
      if(!scope)return unavailable
      const q=selection.safeParse(input)
      if(!q.success)return invalid
      const {rows}=await db.query<ReadRow>(`${verifiedActor}
        SELECT root.dataset_id,root.version_id,root.envelope,(
          SELECT jsonb_agg(jsonb_build_object('seq',e.seq,
            'at_ms',floor(extract(epoch from e.recorded_at)*1000)::double precision,
            'actor_mandate_id',e.actor_mandate_id,'decision_ref',e.decision_ref) ORDER BY e.seq)
          FROM ayn_gis_fixture.boundary_version_events e
          WHERE (e.workspace_id,e.dataset_id,e.version_id)=(root.workspace_id,root.dataset_id,root.version_id)
        ) AS events
        FROM actor a CROSS JOIN LATERAL jsonb_array_elements($6::jsonb) WITH ORDINALITY s(version,ord)
        JOIN ayn_gis_fixture.boundary_version_events root ON root.workspace_id=a.workspace_id AND root.seq=1
          AND root.dataset_id=s.version->>'datasetId' AND root.version_id=s.version->>'versionId'
        ORDER BY s.ord`,[...scope,JSON.stringify(q.data)])
      if(rows.length!==q.data.length)return unavailable
      const versions=await Promise.all(rows.map(async row=>{
        const envelope=await validateGeographicBoundaryProvenance(row.envelope)
        if(envelope.boundary.workspaceId!==actor.workspaceId || envelope.boundary.datasetId!==row.dataset_id ||
          envelope.boundary.boundaryVersion!==row.version_id) throw new Error('Fixture boundary identity mismatch')
        const history=row.events.map(e=>({step:phaseNames[e.seq-1]!,recordedAt:new Date(e.at_ms).toISOString(),
          mandateId:e.actor_mandate_id,decisionRef:e.decision_ref}))
        return {envelope,step:history.at(-1)!.step,history}
      })).catch(()=>null)
      return versions?{status:'ok',synthetic:true,versions} as const:unavailable
    },
  }
}
