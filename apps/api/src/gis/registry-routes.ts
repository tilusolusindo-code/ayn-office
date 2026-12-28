import {Hono} from 'hono'
import {workspaceId} from '../../../../packages/contracts/src/agenda'
import {delegationId} from '../../../../packages/contracts/src/delegation'
import {gisRegistryResponse} from '../../../../packages/contracts/src/gis-registry'
import {accessIdentityAuth,sessionId} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'
import {scopePostgres} from '../postgres/request-scope'

type Db=QueryClient & TransactionClient
type RegistryRow={
  dataset_id:string;dataset_kind:'administrative_boundary'|'electoral_district_boundary'
  producer_name:string;steward_name:string;source_portal:string;source_item_id:string
  jurisdiction_code:'ID-JK';title:string;source_url:string;archived:boolean;dataset_created_at:string
  version_id:string|null;source_release:string|null;source_published_at:string|null
  license_identifier:string|null;license_url:string|null
  reuse_status:'unknown'|'permission_required'|'permission_requested'|'permission_granted'|'open_license_verified'|'prohibited'|null
  permitted_operations:string[]|null;intended_operations:string[]|null
  attribution_text:string|null;valid_from:string|null;valid_until:string|null
  crs:string|null;geometry_format:'GeoJSON'|'GPKG'|'Shapefile'|'other_reviewed'|null
  feature_count:number|null;latest_decision:'submitted'|'returned'|'approved_for_uat'|'rejected'|null
  can_read_geometry:boolean;version_created_at:string|null;version_total:number
}
const base='/api/v1/workspaces/:workspaceId/gis/:mandateId/registry'
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}
const datasetLimit=200
const versionLimit=200

/** Owner-only read model. Evidence and grant/scope event rows are never enumerated. */
export function gisRegistryRoutes(
  verify:AccessVerifier,database:(env:WorkerBindings)=>Db,enabled:(env:WorkerBindings)=>boolean=()=>false,
) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  app.notFound(c=>c.json({error:{code:'not_found'}},404,headers))
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,headers))

  app.get(base,async c=>{
    if(c.env.APP_MODE!=='development'||!enabled(c.env))return c.notFound()
    const token=sessionId(c)
    const access=token&&await session(c)
    if(!token||!access)return c.json({error:{code:'unauthorized'}},401,headers)
    if(new URL(c.req.url).searchParams.size)return c.json({error:{code:'invalid_request'}},400,headers)

    const workspace=workspaceId.safeParse(c.req.param('workspaceId'))
    const mandate=delegationId.safeParse(c.req.param('mandateId'))
    if(!workspace.success||!mandate.success)return c.notFound()

    const db=scopePostgres(database(c.env),access.identity.subject,token,mandate.data)
    try {
      const {rows:actors}=await db.query<{
        id:string;workspace_id:string;role:string;event_id:string|null;division_id:string|null
      }>(`SELECT a.id,a.workspace_id,a.role,a.event_id,a.division_id
        FROM ayn_office.staging_actor(true) a
        WHERE a.id=$1 AND a.workspace_id=$2`,[mandate.data,workspace.data])
      const actor=actors[0]
      if(!actor)return c.notFound()
      if(actor.role!=='owner'||actor.event_id!==null||actor.division_id!==null)
        return c.json({error:{code:'forbidden'}},403,headers)

      const query = `
        WITH dataset_page AS (
          SELECT d.*,
            EXISTS (
              SELECT 1 FROM ayn_office.gis_dataset_decisions archived
              WHERE archived.workspace_id=d.workspace_id
                AND archived.dataset_id=d.dataset_id
                AND archived.version_id IS NULL AND archived.action='archived'
            ) AS archived
          FROM ayn_office.gis_datasets d
          WHERE d.workspace_id=$1
          ORDER BY d.title,d.dataset_id
          LIMIT ${datasetLimit+1}
        )
        SELECT
          d.dataset_id::text,d.dataset_kind,d.producer_name,d.steward_name,d.source_portal,
          d.source_item_id,d.jurisdiction_code,d.title,d.source_url,d.archived,
          d.created_at::text AS dataset_created_at,
          v.version_id::text,v.source_release,v.source_published_at::text AS source_published_at,
          v.license_identifier,v.license_url,v.reuse_status,
          v.permitted_operations,v.intended_operations,v.attribution_text,
          v.valid_from::text AS valid_from,v.valid_until::text AS valid_until,
          v.crs,v.geometry_format,v.feature_count,
          decision.action AS latest_decision,
          CASE WHEN v.version_id IS NULL THEN false
            ELSE ayn_office.gis_can_read_dataset_version(
              $1,$2,d.dataset_id,v.version_id
            ) END AS can_read_geometry,
          v.created_at::text AS version_created_at,
          COALESCE(v.version_total,0)::integer AS version_total
        FROM dataset_page d
        LEFT JOIN LATERAL (
          SELECT ver.*,count(*) OVER() AS version_total
          FROM ayn_office.gis_dataset_versions ver
          WHERE ver.workspace_id=d.workspace_id AND ver.dataset_id=d.dataset_id
          ORDER BY ver.source_published_at DESC NULLS LAST,ver.created_at DESC,ver.version_id
          LIMIT ${versionLimit+1}
        ) v ON true
        LEFT JOIN LATERAL (
          SELECT dec.action
          FROM ayn_office.gis_dataset_decisions dec
          WHERE dec.workspace_id=d.workspace_id AND dec.dataset_id=d.dataset_id
            AND dec.version_id=v.version_id AND dec.action<>'archived'
          ORDER BY dec.occurred_at DESC,dec.decision_id DESC
          LIMIT 1
        ) decision ON true
        ORDER BY d.title,d.dataset_id,v.source_published_at DESC NULLS LAST,v.created_at DESC,v.version_id
      `
      const {rows}=await db.query<RegistryRow>(query,[workspace.data,mandate.data])
      const byId=new Map<string,{dataset:RegistryRow;versions:RegistryRow[]}>()
      let truncated=rows.some(row=>row.version_total>versionLimit)
      for(const row of rows) {
        let entry=byId.get(row.dataset_id)
        if(!entry) {
          if(byId.size===datasetLimit){truncated=true;continue}
          entry={dataset:row,versions:[]}
          byId.set(row.dataset_id,entry)
        }
        if(row.version_id&&row.source_release&&row.license_identifier&&row.license_url&&row.reuse_status
          &&row.attribution_text&&row.valid_from&&row.crs&&row.geometry_format&&row.version_created_at
          &&entry.versions.length<versionLimit)entry.versions.push(row)
      }
      const payload=gisRegistryResponse.parse({
        workspaceId:workspace.data,truncated,
        datasets:[...byId.values()].map(({dataset,versions})=>({
          datasetId:dataset.dataset_id,datasetKind:dataset.dataset_kind,
          producerName:dataset.producer_name,stewardName:dataset.steward_name,
          sourcePortal:dataset.source_portal,sourceItemId:dataset.source_item_id,
          jurisdictionCode:dataset.jurisdiction_code,title:dataset.title,sourceUrl:dataset.source_url,
          archived:dataset.archived,createdAt:dataset.dataset_created_at,
          versions:versions.map(version=>({
            versionId:version.version_id,sourceRelease:version.source_release,
            sourcePublishedAt:version.source_published_at,licenseIdentifier:version.license_identifier,
            licenseUrl:version.license_url,reuseStatus:version.reuse_status,
            permittedOperations:version.permitted_operations??[],intendedOperations:version.intended_operations??[],
            attributionText:version.attribution_text,validFrom:version.valid_from,validUntil:version.valid_until,
            crs:version.crs,geometryFormat:version.geometry_format,featureCount:version.feature_count,
            latestDecision:version.latest_decision,canReadGeometry:version.can_read_geometry,
            createdAt:version.version_created_at,
          })),
        })),
      })
      return c.json(payload,200,headers)
    } catch {
      return c.json({error:{code:'unavailable'}},503,headers)
    }
  })
  app.all(base+'/*',c=>c.json({error:{code:'not_found'}},404,headers))
  return app
}
