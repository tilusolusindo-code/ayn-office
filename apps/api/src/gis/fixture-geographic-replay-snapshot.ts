import {z} from 'zod'
import {replayVerifiedGeographicBoundaryFixtures} from '../../../../packages/contracts/src/geographic-boundary-provenance'
import type {QueryClient} from '../access/postgres-delegation'
import {fixtureBoundaryRegistry} from './fixture-boundary-registry'
import {fixtureLocationLedger} from './fixture-location-ledger'

type Actor=Parameters<ReturnType<typeof fixtureBoundaryRegistry>['inspect']>[0]
const key=z.string().regex(/^fixture-[a-z0-9-]{1,60}$/)
const version=z.strictObject({datasetId:key,versionId:key})
const date=z.iso.date().refine(value=>/^20[0-9]{2}-/.test(value))
const request=z.strictObject({
  from:date,
  toExclusive:date,
  asOf:z.iso.datetime({precision:3}),
  before:version,
  after:version,
}).refine(({from,toExclusive})=>{
  const days=(Date.parse(toExclusive)-Date.parse(from))/86_400_000
  return days>0&&days<=366*5
})
const definition='fixture-activity-boundary-replay-v1' as const
const unavailable={status:'not_available'} as const
const invalid={status:'invalid_request'} as const
const digest=async(value:unknown)=>Array.from(new Uint8Array(await crypto.subtle.digest(
  'SHA-256',new TextEncoder().encode(JSON.stringify(value)))),byte=>byte.toString(16).padStart(2,'0')).join('')

const replayScope=`WITH actor AS (
  SELECT m.workspace_id
  FROM ayn_office.sessions s JOIN ayn_office.identities i ON i.subject=s.subject
  JOIN ayn_office.active_mandates m ON m.subject=i.subject
  WHERE s.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND m.id=$4 AND m.workspace_id=$5
    AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
    AND m.event_id IS NULL AND m.division_id IS NULL AND m.role IN ('owner','assistant')
)`
type Row<P>={fact_hash:string;payload:P;processed_ms:number}

/**
 * G05 local rehearsal. Scope is a verified fixture identity plus a live IAM
 * mandate, historical facts cutoff, ordered boundary versions and definition.
 * The service writes only the derived store; corrections are parallel results,
 * never updates of an existing snapshot. No runtime or official data.
 */
export async function persistFixtureGeographicReplay(db:QueryClient,actor:Actor,input:unknown) {
  const q=request.safeParse(input)
  if(!q.success)return invalid
  const {from,toExclusive,asOf,before,after}=q.data
  const selected=await fixtureBoundaryRegistry(db).inspect(actor,[before,after])
  if(selected.status!=='ok')return selected.status==='invalid_request'?invalid:unavailable
  if(selected.versions.some(v=>v.step!=='published'&&v.step!=='archived'))return unavailable
  const [prior,next]=selected.versions.map(({envelope:{boundary,release,checksumSha256}})=>({boundary,release,checksumSha256}))
  if(!prior||!next)return unavailable
  const {facts,batch}=await fixtureLocationLedger(db).asOf({workspaceId:actor.workspaceId,from,toExclusive,asOf})
  const {replay,provenance}=await replayVerifiedGeographicBoundaryFixtures({
    batch,before:prior,after:next,period:{from,toExclusive},
  })
  // Hash sequestered source metadata/values; never return the rows themselves.
  const factHash=await digest(facts.map(f=>[
    f.source,f.id,f.revision,f.occurredAt,f.recordedAt,f.sourceRef,f.precisionM,
    f.location.kind==='recorded'?['recorded',f.location.coordinates,f.location.administrativeCode]:
      // Preserve the digest of an older missing fact with no administrative code.
      f.location.administrativeCode===undefined?['missing',f.location.reason]:
        ['missing',f.location.reason,f.location.administrativeCode],f.correctionReason,
  ]))
  const payload={synthetic:true as const,kind:'recorded_activity' as const,period:replay.period,
    timezone:replay.timezone,source:replay.source,factsCutoff:asOf,definition,
    before:replay.before,after:replay.after,provenance,
    addedAreaIds:replay.addedAreaIds,removedAreaIds:replay.removedAreaIds,changed:replay.changed}
  const requestId=await digest([actor.workspaceId,definition,from,toExclusive,asOf,
    [prior.boundary.datasetId,prior.boundary.boundaryVersion,prior.checksumSha256],
    [next.boundary.datasetId,next.boundary.boundaryVersion,next.checksumSha256]])
  const scope=[actor.idHash,actor.identity.subject,actor.identity.email,actor.mandateId,actor.workspaceId,requestId]
  const {rows:[inserted]}=await db.query<Row<typeof payload>>(`${replayScope}
    INSERT INTO ayn_gis_fixture.geographic_replay_snapshots
      (workspace_id,request_id,from_wib,until_wib,facts_cutoff,definition,fact_hash,payload)
    SELECT workspace_id,$6,$7::date,$8::date,$9::timestamptz,$10,$11,$12::jsonb FROM actor
    ON CONFLICT DO NOTHING
    RETURNING fact_hash,payload,floor(extract(epoch from processed_at)*1000)::double precision AS processed_ms`,
  [...scope,from,toExclusive,asOf,definition,factHash,JSON.stringify(payload)])
  const toSnapshot=(r:Row<typeof payload>)=>({
    requestId,factHash:r.fact_hash,processedAt:new Date(r.processed_ms).toISOString(),payload:r.payload,
  })
  if(inserted)return {status:'recorded',snapshot:toSnapshot(inserted)} as const
  const {rows:[stored]}=await db.query<Row<typeof payload>>(`${replayScope}
    SELECT s.fact_hash,s.payload,floor(extract(epoch from s.processed_at)*1000)::double precision AS processed_ms
    FROM actor a JOIN ayn_gis_fixture.geographic_replay_snapshots s ON s.workspace_id=a.workspace_id AND s.request_id=$6`,scope)
  if(!stored)return unavailable
  if(stored.fact_hash!==factHash)return {status:'source_conflict',requestId} as const
  return {status:'replayed',snapshot:toSnapshot(stored)} as const
}
