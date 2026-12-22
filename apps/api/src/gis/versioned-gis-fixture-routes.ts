import {Hono} from 'hono'
import type {Context} from 'hono'
import {
  versionedGisAggregateIndex,versionedGisAggregateLayer,versionedGisAggregateResponse,versionedGisAreaDelta,versionedGisChecksum,versionedGisFixtureId,versionedGisFixtureIndex,
  versionedGisPairQuery,versionedGisPairResponse,versionedGisReplayRequestId,versionedGisReplayResponse,
} from '../../../../packages/contracts/src/versioned-gis-fixture'
import {accessIdentityAuth} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {WorkerBindings} from '../env'
import type {QueryClient} from '../access/postgres-delegation'
import {fixtureAreaAggregateReleases} from './fixture-area-aggregate-release'
import {fixtureBoundaryRegistry} from './fixture-boundary-registry'

const base='/api/v1/workspaces/:workspaceId/gis/fixture/:mandateId'
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}
type ReplayRow={processed_ms:number;from_wib:string;until_wib:string;payload:unknown}
type IndexRow={boundaries:unknown[];replays:unknown[]}
const actorSql=`
  SELECT m.workspace_id FROM ayn_office.sessions session
  JOIN ayn_office.identities i ON session.subject=i.subject
  JOIN ayn_office.active_mandates m ON m.subject=i.subject
  WHERE session.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND m.id=$4 AND m.workspace_id=$5
    AND session.revoked_at IS NULL AND session.expires_at>ayn_office.epoch_seconds()
    AND m.event_id IS NULL AND m.division_id IS NULL AND m.role IN ('owner','assistant')`
const indexSql=`
  WITH actor AS (${actorSql})
  SELECT coalesce((
    SELECT jsonb_agg(jsonb_build_object('datasetId',b.dataset_id,'versionId',b.version_id,
      'step',CASE WHEN b.seq=4 THEN 'archived' ELSE 'published' END) ORDER BY b.dataset_id,b.version_id)
    FROM (SELECT dataset_id,version_id,max(seq) seq FROM ayn_gis_fixture.boundary_version_events
      WHERE workspace_id=a.workspace_id AND seq IN (3,4) GROUP BY dataset_id,version_id
      ORDER BY dataset_id,version_id LIMIT 17) b
  ),'[]'::jsonb) AS boundaries,
  coalesce((
    SELECT jsonb_agg(jsonb_build_object('requestId',r.request_id,'period',
      jsonb_build_object('from',to_char(r.from_wib,'YYYY-MM-DD'),'toExclusive',to_char(r.until_wib,'YYYY-MM-DD')),
      'processedAt',to_char(r.processed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
      ORDER BY r.processed_at DESC,r.request_id)
    FROM (SELECT request_id,from_wib,until_wib,processed_at FROM ayn_gis_fixture.geographic_replay_snapshots
      WHERE workspace_id=a.workspace_id ORDER BY processed_at DESC,request_id LIMIT 17) r
  ),'[]'::jsonb) AS replays FROM actor a`
const replaySql=`
  SELECT s.payload,to_char(s.from_wib,'YYYY-MM-DD') AS from_wib,to_char(s.until_wib,'YYYY-MM-DD') AS until_wib,
    floor(extract(epoch from s.processed_at)*1000)::double precision AS processed_ms
  FROM ayn_office.sessions session JOIN ayn_office.identities i ON session.subject=i.subject
  JOIN ayn_office.active_mandates m ON m.subject=i.subject
  JOIN ayn_gis_fixture.geographic_replay_snapshots s ON s.workspace_id=m.workspace_id AND s.request_id=$6
  WHERE session.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND m.id=$4 AND m.workspace_id=$5
    AND session.revoked_at IS NULL AND session.expires_at>ayn_office.epoch_seconds()
    AND m.event_id IS NULL AND m.division_id IS NULL AND m.role IN ('owner','assistant')`

type ReadClient=QueryClient|((env:WorkerBindings,mandateId:string)=>QueryClient)
const fixtureLoopback=(hostname:string)=>['localhost','127.0.0.1','[::1]'].includes(hostname)

/** Persisted reads only. The runtime mount additionally requires direct loopback. */
export function versionedGisFixtureRoutes(verify:AccessVerifier,db:ReadClient,loopbackOnly=false) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  const client=(c:Context<AccessEnv>,mandate:string)=>typeof db==='function'?db(c.env,mandate):db
  const notFound=(c:Context<AccessEnv>)=>c.json({error:{code:'not_found'}},404,headers)
  app.notFound(notFound)
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,headers))
  const scope=async(c:Context<AccessEnv>)=>{
    if(c.env.APP_MODE!=='development'||(loopbackOnly&&!fixtureLoopback(new URL(c.req.url).hostname)))return notFound(c)
    const access=await session(c)
    if(!access)return c.json({error:{code:'unauthorized'}},401,headers)
    const workspace=versionedGisFixtureId.safeParse(c.req.param('workspaceId'))
    const mandate=versionedGisFixtureId.safeParse(c.req.param('mandateId'))
    if(!workspace.success||!mandate.success)return notFound(c)
    return {...access,workspaceId:workspace.data,mandateId:mandate.data}
  }
  const invalid=(c:Context<AccessEnv>)=>c.json({error:{code:'invalid_request'}},400,headers)

  app.get(base,async c=>{
    const actor=await scope(c)
    if(actor instanceof Response)return actor
    if(new URL(c.req.url).searchParams.size)return invalid(c)
    const db=client(c,actor.mandateId)
    const {rows:[row]}=await db.query<IndexRow>(indexSql,[
      actor.idHash,actor.identity.subject,actor.identity.email,actor.mandateId,actor.workspaceId,
    ])
    if(!row)return notFound(c)
    return c.json(versionedGisFixtureIndex.parse({
      synthetic:true,official:false,timezone:'Asia/Jakarta',
      boundaries:row.boundaries.slice(0,16),moreBoundaries:row.boundaries.length>16,
      replays:row.replays.slice(0,16),moreReplays:row.replays.length>16,
    }),200,headers)
  })

  app.get(base+'/boundary-pair',async c=>{
    const actor=await scope(c)
    if(actor instanceof Response)return actor
    const params=new URL(c.req.url).searchParams
    const unique=Object.fromEntries(params)
    const q=versionedGisPairQuery.safeParse(unique)
    if(!q.success||params.size!==Object.keys(unique).length)return invalid(c)
    const {beforeDataset,beforeVersion,afterDataset,afterVersion}=q.data
    const result=await fixtureBoundaryRegistry(client(c,actor.mandateId)).inspect(actor,[
      {datasetId:beforeDataset,versionId:beforeVersion},{datasetId:afterDataset,versionId:afterVersion},
    ])
    if(result.status!=='ok'||result.versions.some(v=>v.step!=='published'&&v.step!=='archived'))return notFound(c)
    const [before,after]=result.versions.map(({envelope,step})=>{
      const {workspaceId,synthetic,areas,...boundary}=envelope.boundary
      void workspaceId;void synthetic
      return {boundary,step,official:false,areaIds:areas.map(a=>a.id).sort(),
        provenance:{release:envelope.release,checksumSha256:envelope.checksumSha256}}
    })
    if(!before||!after)return notFound(c)
    const areaDelta=q.data.includeAreaDelta?versionedGisAreaDelta(before.areaIds,after.areaIds):undefined
    return c.json(versionedGisPairResponse.parse({synthetic:true,before,after,...(areaDelta?{areaDelta}:{})}),200,headers)
  })
  app.get(base+'/replays/:requestId',async c=>{
    const actor=await scope(c)
    if(actor instanceof Response)return actor
    if(new URL(c.req.url).searchParams.size)return invalid(c)
    const id=versionedGisChecksum.safeParse(c.req.param('requestId'))
    if(!id.success)return notFound(c)
    const {rows:[row]}=await client(c,actor.mandateId).query<ReplayRow>(replaySql,[
      actor.idHash,actor.identity.subject,actor.identity.email,actor.mandateId,actor.workspaceId,id.data,
    ])
    if(!row)return notFound(c)
    const replay=versionedGisReplayResponse.safeParse({
      requestId:id.data,processedAt:new Date(row.processed_ms).toISOString(),payload:row.payload,
    })
    if(!replay.success)return notFound(c)
    const {payload}=replay.data
    // Bind the addressed receipt to its own scope, without reading the source
    // ledger or the private fact hash. Also reject disagreement with index metadata.
    if(payload.period.from!==row.from_wib||payload.period.toExclusive!==row.until_wib||
      await versionedGisReplayRequestId(actor.workspaceId,payload)!==id.data)return notFound(c)
    return c.json(replay.data,200,headers)
  })
  app.get(base+'/area-aggregates/:layer',async c=>{
    const actor=await scope(c)
    if(actor instanceof Response)return actor
    if(new URL(c.req.url).searchParams.size)return invalid(c)
    const layer=versionedGisAggregateLayer.safeParse(c.req.param('layer'))
    if(!layer.success)return notFound(c)
    const result=await fixtureAreaAggregateReleases(client(c,actor.mandateId)).list(actor,layer.data)
    if(result.status!=='ok')return notFound(c)
    return c.json(versionedGisAggregateIndex.parse(result.index),200,headers)
  })
  app.get(base+'/area-aggregates/:layer/:releaseId',async c=>{
    const actor=await scope(c)
    if(actor instanceof Response)return actor
    if(new URL(c.req.url).searchParams.size)return invalid(c)
    const layer=versionedGisAggregateLayer.safeParse(c.req.param('layer'))
    const releaseId=versionedGisFixtureId.safeParse(c.req.param('releaseId'))
    if(!layer.success||!releaseId.success)return notFound(c)
    const result=await fixtureAreaAggregateReleases(client(c,actor.mandateId)).read(actor,{layer:layer.data,releaseId:releaseId.data})
    if(result.status!=='ok')return notFound(c)
    return c.json(versionedGisAggregateResponse.parse(result.aggregate),200,headers)
  })
  // A mounted Hono child's default notFound is not inherited by its parent.
  app.all(base,notFound)
  app.all(base+'/*',notFound)
  return app
}
