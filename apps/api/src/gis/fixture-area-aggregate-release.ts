import {z} from 'zod'
import {versionedGisAggregateResponse} from '../../../../packages/contracts/src/versioned-gis-fixture'
import type {QueryClient} from '../access/postgres-delegation'
import {fixtureBoundaryRegistry} from './fixture-boundary-registry'

type Actor=Parameters<ReturnType<typeof fixtureBoundaryRegistry>['inspect']>[0]
const fixtureId=z.string().regex(/^fixture-[a-z0-9-]{1,60}$/)
const areaId=z.string().regex(/^[a-z0-9][a-z0-9._-]{0,95}$/)
const layer=z.enum(['registered_electors','polling_places','population'])
const ref=z.strictObject({layer,releaseId:fixtureId})
const boundary=z.strictObject({
  datasetId:fixtureId,versionId:fixtureId,checksumSha256:z.string().regex(/^[a-f0-9]{64}$/),
})
const period=z.strictObject({from:z.iso.date(),toExclusive:z.iso.date()})
  .refine(({from,toExclusive})=>from<toExclusive)
const source=z.strictObject({
  origin:z.literal('synthetic_fixture'),
  usage:z.literal('fixture_only'),
  dataset:fixtureId,
  edition:fixtureId,
  publishedOn:z.iso.date(),
  attribution:z.string().regex(/^fixture-[a-z0-9-]{1,60}$/),
})
const input=ref.extend({synthetic:z.literal(true),boundary,period,source,
  cells:z.array(z.strictObject({areaId,count:z.int().min(0).max(1_000_000_000)})).min(1).max(64),
}).refine(({cells})=>new Set(cells.map(c=>c.areaId)).size===cells.length)
const policy='fixture-suppress-below-10' as const
const unavailable={status:'not_available'} as const
const invalid={status:'invalid_request'} as const
const scopeSql=`WITH actor AS (
  SELECT m.id,m.workspace_id,m.role FROM ayn_office.sessions s
  JOIN ayn_office.identities i ON i.subject=s.subject
  JOIN ayn_office.active_mandates m ON m.subject=i.subject
  WHERE s.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND m.id=$4 AND m.workspace_id=$5
    AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
    AND m.event_id IS NULL AND m.division_id IS NULL AND m.role IN ('owner','assistant')
)`
const bind=(actor:Actor)=>[actor.idHash,actor.identity.subject,actor.identity.email,actor.mandateId,actor.workspaceId]

function screen(q:z.infer<typeof input>,areas:string[]) {
  const indexed=new Map(q.cells.map(c=>[c.areaId,c.count]))
  return {
    synthetic:true as const,official:false as const,kind:'separate_area_aggregate' as const,
    layer:q.layer,releaseId:q.releaseId,period:q.period,source:q.source,boundary:q.boundary,
    timezone:'Asia/Jakarta' as const,policy,
    unit:q.layer==='polling_places'?'places' as const:'people_count' as const,
    coverage:indexed.size===areas.length?'all_boundary_areas' as const:'partial' as const,
    cells:[...areas].sort().map(areaId=>{
      const count=indexed.get(areaId)
      if(count===undefined)return {areaId,state:'not_supplied',count:null} as const
      if(count<10)return {areaId,state:'suppressed',count:null} as const
      return {areaId,state:'provided',count} as const
    }),
  }
}

/**
 * Fixture-only administrative layer loader. It cannot ingest real releases,
 * electoral results, candidate/vote fields, or individual records. Never joins
 * these cells to activity or extrapolates them. The fixture threshold is not an
 * approved real-data disclosure or differencing policy.
 */
export function fixtureAreaAggregateReleases(db:QueryClient) {
  return {
    async append(actor:Actor,data:unknown) {
      if(!fixtureId.safeParse(actor.workspaceId).success)return unavailable
      const parsed=input.safeParse(data)
      if(!parsed.success)return invalid
      const q=parsed.data
      const {datasetId,versionId,checksumSha256}=q.boundary
      const result=await fixtureBoundaryRegistry(db).inspect(actor,[{datasetId,versionId}])
      if(result.status!=='ok')return unavailable
      const selected=result.versions[0]
      if(!selected||(selected.step!=='published'&&selected.step!=='archived')||
        selected.envelope.checksumSha256!==checksumSha256)return unavailable
      const available=selected.envelope.boundary.areas.map(a=>a.id)
      const availableIds=new Set(available)
      if(q.cells.some(c=>!availableIds.has(c.areaId)))return invalid
      // Discard the exact small counts before storage. No total or raw-count hash.
      const payload=JSON.stringify(screen(q,available))
      const params=[...bind(actor),q.layer,q.releaseId,datasetId,versionId,payload]
      const {rows}=await db.query<{release_id:string}>(`${scopeSql}
        INSERT INTO ayn_gis_fixture.area_aggregate_releases
          (workspace_id,layer,release_id,dataset_id,version_id,approved_by,screened)
        SELECT a.workspace_id,$6,$7,$8,$9,a.id,$10::jsonb FROM actor a WHERE a.role='owner'
        ON CONFLICT DO NOTHING RETURNING release_id`,params)
      if(rows.length)return {status:'recorded'} as const
      const {rows:[found]}=await db.query<{matches:boolean}>(`${scopeSql}
        SELECT s.screened=$10::jsonb AND s.dataset_id=$8 AND s.version_id=$9 AS matches
        FROM actor a JOIN ayn_gis_fixture.area_aggregate_releases s
          ON s.workspace_id=a.workspace_id AND s.layer=$6 AND s.release_id=$7
        WHERE a.role='owner'`,params)
      if(!found)return unavailable
      return found.matches?{status:'replayed'} as const:{status:'conflict'} as const
    },

    async list(actor:Actor,data:unknown) {
      if(!fixtureId.safeParse(actor.workspaceId).success)return unavailable
      const kind=layer.safeParse(data)
      if(!kind.success)return invalid
      const {rows}=await db.query<{release_id:string|null;screened:unknown}>(`${scopeSql}
        SELECT s.release_id,s.screened FROM actor a LEFT JOIN LATERAL (
          SELECT release_id,screened FROM ayn_gis_fixture.area_aggregate_releases
          WHERE workspace_id=a.workspace_id AND layer=$6 ORDER BY release_id LIMIT 17
        ) s ON true`,[...bind(actor),kind.data])
      if(!rows.length)return unavailable
      const releases=[]
      for(const {release_id,screened} of rows.slice(0,16)){
        if(release_id===null)continue
        const value=versionedGisAggregateResponse.safeParse(screened)
        if(!value.success||value.data.releaseId!==release_id||value.data.layer!==kind.data)return unavailable
        const {cells,...description}=value.data
        void cells
        releases.push(description)
      }
      return {status:'ok',index:{synthetic:true,official:false,layer:kind.data,releases,more:rows.length>16}} as const
    },

    async read(actor:Actor,data:unknown) {
      if(!fixtureId.safeParse(actor.workspaceId).success)return unavailable
      const parsed=ref.safeParse(data)
      if(!parsed.success)return invalid
      const {layer:kind,releaseId}=parsed.data
      const {rows:[result]}=await db.query<{screened:unknown}>(`${scopeSql}
        SELECT s.screened FROM actor a JOIN ayn_gis_fixture.area_aggregate_releases s
          ON s.workspace_id=a.workspace_id AND s.layer=$6 AND s.release_id=$7`,[...bind(actor),kind,releaseId])
      if(!result)return unavailable
      const screened=versionedGisAggregateResponse.safeParse(result.screened)
      // Verify persisted metadata against the row addressed by this request.
      // Do not publish inconsistent receipts or fall back to unscreened data.
      if(!screened.success||screened.data.layer!==kind||screened.data.releaseId!==releaseId)
        return unavailable
      return {status:'ok',aggregate:screened.data} as const
    },
  }
}
