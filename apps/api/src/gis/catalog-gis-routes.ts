import {Hono} from 'hono'
import {workspaceId} from '../../../../packages/contracts/src/agenda'
import {delegationId} from '../../../../packages/contracts/src/delegation'
import {catalogGisQuery,catalogGisResponse} from '../../../../packages/contracts/src/catalog-gis'
import {accessIdentityAuth,sessionId} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'
import {scopePostgres} from '../postgres/request-scope'

type Db=QueryClient & TransactionClient
type CatalogRow={catalog_id:string;pora_events:number;office_agenda:number}
const wibStart=(day:string)=>Date.parse(day+'T00:00:00+07:00')
const headers={'Cache-Control':'no-store'}

/** Development-only synthetic aggregate route; mounted by the staging Worker behind the V3.3 release gate. Not a registered geometry/data-layer endpoint. */
export function catalogGisRoutes(
  verify:AccessVerifier,database:(env:WorkerBindings)=>Db,releaseEnabled:(env:WorkerBindings)=>boolean=()=>false,
) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  app.notFound(c=>c.json({error:{code:'not_found'}},404,headers))
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,headers))
  app.get('/api/v1/workspaces/:workspaceId/gis/:mandateId/catalog-activity',async c=>{
    if(c.env.APP_MODE!=='development'||!releaseEnabled(c.env))return c.notFound()
    const token=sessionId(c)
    const actor=token&&await session(c)
    if(!token||!actor)return c.json({error:{code:'unauthorized'}},401,headers)
    const workspace=workspaceId.safeParse(c.req.param('workspaceId'))
    const mandate=delegationId.safeParse(c.req.param('mandateId'))
    if(!workspace.success||!mandate.success)return c.notFound()
    const params=new URL(c.req.url).searchParams
    const q=catalogGisQuery.safeParse(Object.fromEntries(params))
    if(!q.success||params.size!==2)return c.json({error:{code:'invalid_request'}},400,headers)

    const db=scopePostgres(database(c.env),actor.identity.subject,token,mandate.data)
    const {rows}=await db.query<CatalogRow>(`SELECT catalog_id,pora_events::double precision,office_agenda::double precision
      FROM ayn_office.gis_catalog_activity_counts($1,$2,$3,$4,$5)`,
    [workspace.data,mandate.data,actor.identity.email,wibStart(q.data.from),wibStart(q.data.toExclusive)])
    if(!rows.length)return c.notFound()
    return c.json(catalogGisResponse.parse({
      metric:'catalog_activity_starts',locationCatalog:'synthetic',coverage:'current_rows_with_catalog_location',
      timezone:'Asia/Jakarta',period:q.data,workspaceId:workspace.data,
      cells:rows.map(r=>({catalogId:r.catalog_id,poraEvents:r.pora_events,officeAgenda:r.office_agenda})),
    }),200,headers)
  })
  return app
}
