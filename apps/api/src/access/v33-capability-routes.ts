import {Hono} from 'hono'
import {workspaceId} from '../../../../packages/contracts/src/agenda'
import {delegationId} from '../../../../packages/contracts/src/delegation'
import {v33CapabilitiesResponse} from '../../../../packages/contracts/src/v33-capabilities'
import {accessIdentityAuth,sessionId} from './auth'
import type {AccessEnv,AccessVerifier} from './auth'
import type {WorkerBindings} from '../env'
import type {QueryClient,TransactionClient} from './postgres-delegation'
import {scopePostgres} from '../postgres/request-scope'

const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
type Db=QueryClient&TransactionClient
type Capabilities={campaign:boolean;campaignPlanSupersession:boolean;campaignLocationBinding:boolean;catalogGis:boolean;annualAgenda:boolean;annualCash:boolean}

export function v33CapabilityRoutes(verify:AccessVerifier,database:(env:WorkerBindings)=>Db,
  enabled:(env:WorkerBindings)=>boolean=()=>false) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,headers))
  app.get('/api/v1/workspaces/:workspaceId/v33-capabilities',async c=>{
    if(c.env.APP_MODE!=='development'||!enabled(c.env))return c.json({error:{code:'not_found'}},404,headers)
    const token=sessionId(c),access=token&&await session(c)
    if(!access||!token)return c.json({error:{code:'unauthorized'}},401,headers)
    const scope=workspaceId.safeParse(c.req.param('workspaceId'))
    const params=new URL(c.req.url).searchParams
    const mandate=delegationId.safeParse(params.get('mandateId'))
    if(!scope.success||!mandate.success||params.size!==1)return c.json({error:{code:'invalid_request'}},400,headers)
    const db=scopePostgres(database(c.env),access.identity.subject,token,mandate.data)
    const {rows:[caps]}=await db.query<Capabilities>(`
      SELECT
        (a.division_id IS NULL AND ((a.event_id IS NULL AND a.role IN ('owner','assistant'))
          OR (a.event_id IS NOT NULL AND a.role='event_lead'))
          AND to_regclass('ayn_office.campaign_registers') IS NOT NULL
          AND to_regclass('ayn_office.campaign_register_plans') IS NOT NULL) AS campaign,
        (a.division_id IS NULL AND ((a.event_id IS NULL AND a.role IN ('owner','assistant'))
          OR (a.event_id IS NOT NULL AND a.role='event_lead'))
          AND to_regclass('ayn_office.campaign_register_supersessions') IS NOT NULL) AS "campaignPlanSupersession",
        ($3::int=1 AND a.event_id IS NULL AND a.division_id IS NULL AND a.role='owner'
          AND to_regclass('ayn_office.campaign_entry_catalog_bindings') IS NOT NULL
          AND to_regprocedure('ayn_office.staging_campaign_entry_catalog_source(text,uuid,uuid)') IS NOT NULL
          AND to_regprocedure('ayn_office.staging_confirm_campaign_entry_catalog(text,uuid,uuid,uuid,text,bigint,text,boolean)') IS NOT NULL)
          AS "campaignLocationBinding",
        (a.event_id IS NULL AND a.division_id IS NULL AND a.role IN ('owner','assistant')
          AND to_regprocedure('ayn_office.gis_catalog_activity_counts(text,text,text,bigint,bigint)') IS NOT NULL) AS "catalogGis",
        (a.event_id IS NULL AND a.division_id IS NULL AND a.role IN ('owner','assistant')
          AND to_regclass('ayn_office.annual_agenda_finals') IS NOT NULL) AS "annualAgenda",
        (a.event_id IS NULL AND a.division_id IS NULL AND a.role IN ('owner','treasurer')
          AND to_regclass('ayn_office.finance_annual_cash_classifications') IS NOT NULL) AS "annualCash"
      FROM ayn_office.staging_actor() a JOIN ayn_office.identities i ON i.subject=a.subject
      WHERE a.workspace_id=$1 AND i.email=$2
    `,[scope.data,access.identity.email,c.env.ENABLE_POSTGRES_STAGING_CAMPAIGN_LOCATION_BINDING==='true'?1:0])
    if(!caps)return c.json({error:{code:'not_found'}},404,headers)
    const {campaignLocationBinding,...base}=caps
    return c.json(v33CapabilitiesResponse.parse({...base,...(campaignLocationBinding?{campaignLocationBinding:true}:{})}),200,headers)
  })
  return app
}
