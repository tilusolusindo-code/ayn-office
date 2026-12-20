import {Hono} from 'hono'
import type {Context} from 'hono'
import {
  versionedGisAggregateLayer,versionedGisAggregateResponse,versionedGisChecksum,versionedGisFixtureId,
  versionedGisPairQuery,versionedGisPairResponse,versionedGisReplayResponse,
} from '../../../../packages/contracts/src/versioned-gis-fixture'
import {accessIdentityAuth} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient} from '../access/postgres-delegation'
import {fixtureAreaAggregateReleases} from './fixture-area-aggregate-release'
import {fixtureBoundaryRegistry} from './fixture-boundary-registry'

const base='/api/v1/workspaces/:workspaceId/gis/fixture/:mandateId'
const headers={'Cache-Control':'no-store'}
type ReplayRow={processed_ms:number;payload:unknown}
const replaySql=`
  SELECT s.payload,floor(extract(epoch from s.processed_at)*1000)::double precision AS processed_ms
  FROM ayn_office.sessions session JOIN ayn_office.identities i ON session.subject=i.subject
  JOIN ayn_office.active_mandates m ON m.subject=i.subject
  JOIN ayn_gis_fixture.geographic_replay_snapshots s ON s.workspace_id=m.workspace_id AND s.request_id=$6
  WHERE session.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND m.id=$4 AND m.workspace_id=$5
    AND session.revoked_at IS NULL AND session.expires_at>ayn_office.epoch_seconds()
    AND m.event_id IS NULL AND m.division_id IS NULL AND m.role IN ('owner','assistant')`

/** Local fixture bridge only, exposing persisted reads, never the capture operation. */
export function versionedGisFixtureRoutes(verify:AccessVerifier,db:QueryClient) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  const registry=fixtureBoundaryRegistry(db)
  const releases=fixtureAreaAggregateReleases(db)
  app.notFound(c=>c.json({error:{code:'not_found'}},404,headers))
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,headers))
  const scope=async(c:Context<AccessEnv>)=>{
    if(c.env.APP_MODE!=='development')return c.notFound()
    const access=await session(c)
    if(!access)return c.json({error:{code:'unauthorized'}},401,headers)
    const workspace=versionedGisFixtureId.safeParse(c.req.param('workspaceId'))
    const mandate=versionedGisFixtureId.safeParse(c.req.param('mandateId'))
    if(!workspace.success||!mandate.success)return c.notFound()
    return {...access,workspaceId:workspace.data,mandateId:mandate.data}
  }
  const invalid=(c:Context<AccessEnv>)=>c.json({error:{code:'invalid_request'}},400,headers)

  app.get(base+'/boundary-pair',async c=>{
    const actor=await scope(c)
    if(actor instanceof Response)return actor
    const params=new URL(c.req.url).searchParams
    const unique=Object.fromEntries(params)
    const q=versionedGisPairQuery.safeParse(unique)
    if(!q.success||params.size!==Object.keys(unique).length)return invalid(c)
    const {beforeDataset,beforeVersion,afterDataset,afterVersion}=q.data
    const result=await registry.inspect(actor,[
      {datasetId:beforeDataset,versionId:beforeVersion},{datasetId:afterDataset,versionId:afterVersion},
    ])
    if(result.status!=='ok'||result.versions.some(v=>v.step!=='published'&&v.step!=='archived'))return c.notFound()
    const [before,after]=result.versions.map(({envelope,step})=>{
      const {workspaceId,synthetic,areas,...boundary}=envelope.boundary
      void workspaceId;void synthetic
      return {boundary,step,official:false,areaIds:areas.map(a=>a.id).sort(),
        provenance:{release:envelope.release,checksumSha256:envelope.checksumSha256}}
    })
    return c.json(versionedGisPairResponse.parse({synthetic:true,before,after}),200,headers)
  })
  app.get(base+'/replays/:requestId',async c=>{
    const actor=await scope(c)
    if(actor instanceof Response)return actor
    if(new URL(c.req.url).searchParams.size)return invalid(c)
    const id=versionedGisChecksum.safeParse(c.req.param('requestId'))
    if(!id.success)return c.notFound()
    const {rows:[row]}=await db.query<ReplayRow>(replaySql,[
      actor.idHash,actor.identity.subject,actor.identity.email,actor.mandateId,actor.workspaceId,id.data,
    ])
    if(!row)return c.notFound()
    return c.json(versionedGisReplayResponse.parse({
      requestId:id.data,processedAt:new Date(row.processed_ms).toISOString(),payload:row.payload,
    }),200,headers)
  })
  app.get(base+'/area-aggregates/:layer/:releaseId',async c=>{
    const actor=await scope(c)
    if(actor instanceof Response)return actor
    if(new URL(c.req.url).searchParams.size)return invalid(c)
    const layer=versionedGisAggregateLayer.safeParse(c.req.param('layer'))
    const releaseId=versionedGisFixtureId.safeParse(c.req.param('releaseId'))
    if(!layer.success||!releaseId.success)return c.notFound()
    const result=await releases.read(actor,{layer:layer.data,releaseId:releaseId.data})
    if(result.status!=='ok')return c.notFound()
    return c.json(versionedGisAggregateResponse.parse(result.aggregate),200,headers)
  })
  return app
}
