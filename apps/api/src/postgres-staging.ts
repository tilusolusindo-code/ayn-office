import {campaignRuntimeSupersessionRoutes} from './campaign/runtime-supersession-routes'
import {postgresCampaignSupersession} from './campaign/postgres-campaign-supersession'
import {campaignRuntimeReconciliationRoutes} from './campaign/campaign-reconciliation-runtime-routes'
import {campaignRuntimeSourceLinksRoutes} from './campaign/runtime-source-link-routes'
import {postgresCampaignSourceLinks} from './campaign/postgres-campaign-source-links'
import {annualAgendaComparisonRoutes} from './analytics/annual-agenda-comparison-routes'
import {annualAgendaNativeDownloadRoutes} from './analytics/annual-agenda-native-download-routes'
import {v33CapabilityRoutes} from './access/v33-capability-routes'
import {campaignRuntimeRoutes} from './campaign/runtime-routes'
import {postgresCampaignRegister} from './campaign/postgres-campaign-register'
import {versionedGisFixtureRoutes} from './gis/versioned-gis-fixture-routes'
import {gisGeometryRoutes} from './gis/geometry-routes'
import {gisRegistryRoutes} from './gis/registry-routes'
import {gisRegistryCommandRoutes} from './gis/registry-command-routes'
import {catalogGisRoutes} from './gis/catalog-gis-routes'
import {annualCashRoutes} from './analytics/annual-cash-routes'
import {annualPoraCoverageRoutes} from './analytics/annual-pora-coverage-routes'
import {nativeSnapshotReadinessRoutes} from './analytics/native-snapshot-readiness-routes'
import {catalogObservationRoutes} from './gis/catalog-observation-routes'
import {campaignRuntimeAreaCoverageRoutes} from './campaign/campaign-area-coverage-runtime-routes'
import {campaignRuntimePoraContextRoutes} from './campaign/campaign-runtime-pora-context-routes'
import {campaignCatalogBindingRoutes} from './campaign/campaign-catalog-binding-routes'
import {annualAgendaRuntimeRoutes} from './analytics/annual-agenda-runtime-routes'
import {executiveBriefingRoutes} from './analytics/executive-briefing-routes'
import {productionEnvironment, type PostgresProductionBindings} from './postgres-production-policy'
import {HEALTH_PATH} from '@ayn/contracts'
import {Hono} from 'hono'
import type {Context} from 'hono'
import type {ExecutionContext,ScheduledController} from '@cloudflare/workers-types'
import {createAccessVerifier} from './access/identity'
import {sessionId} from './access/auth'
import {scopePostgres} from './postgres/request-scope'
import {accessRoutes} from './access/routes'
import {passwordRoutes} from './access/password-routes'
import {postgresPasswords} from './access/postgres-password'
import {notificationRoutes} from './access/notification-routes'
import {delegationRoutes} from './access/delegation-routes'
import {postgresDelegation,postgresInvitationAcceptance} from './access/postgres-delegation'
import {postgresNotifications} from './access/postgres-notifications'
import {postgresSessions} from './access/postgres-sessions'
import {approvalRoutes} from './approvals/routes'
import {approvalTaskFollowUpRoutes} from './approvals/approval-task-follow-up-routes'
import { secretariatLetterRoutes } from './secretariat/letter-routes'
import { postgresLetters } from './secretariat/postgres-letters'
import { secretariatDocumentRoutes } from './secretariat/routes'
import { postgresDocuments } from './secretariat/postgres-documents'
import { archiveRoutes } from './archive-routes'
import { passiveArchiveRoutes } from './attachment-gateway/routes'
import { postgresArchive } from './postgres-archive'
import { cmsRoutes } from './cms/routes'
import { postgresCms } from './cms/postgres-cms'
import { commerceDemoRoutes } from './commerce-demo/routes'
import { postgresCommerce } from './commerce-demo/postgres-commerce'
import { pushDemoRoutes } from './push/routes'
import { pushSimulationEnabled } from './push/repository'
import { stagingPushUatDeadline } from './push/uat-window'
import { postgresPushRepository } from './push/postgres-repository'
import { runPostgresPushSimulation } from './push/postgres-service'
import {postgresApprovals} from './approvals/postgres-approvals'
import {poraReportRoutes} from './pora/report-routes'
import {postgresPoraReport} from './pora/postgres-report'
import {poraRoutes} from './pora/routes'
import {postgresPoraEvents} from './pora/postgres-events'
import {postgresCommittee} from './pora/postgres-committee'
import {agendaRoutes} from './agenda/routes'
import {agendaAnalyticsRoutes} from './analytics/agenda-analytics-routes'
import {postgresAgenda} from './agenda/postgres-agenda'
import {validateEnv} from './env'
import type {WorkerBindings} from './env'
import {openHyperdrivePostgres} from './postgres/client'
import {googleRoutes} from './google/routes'
import {googleSettings} from './google/client'
import {runAgendaSyncBatch} from './sync/service'
import {POSTGRES_STAGING_ORIGIN} from './postgres-staging-origin'
import {postgresGoogle} from './google/postgres-oauth'
import {googleAllDayImportRehearsal} from './google/all-day-import-rehearsal'
import {recurringImportStore} from './google/recurring-import-rehearsal'
import {postgresGoogleImport} from './google/postgres-import'
import {agendaSyncRoutes} from './sync/routes'
import {postgresAgendaSyncAccess,postgresAgendaSyncJobs} from './sync/postgres-outbox'
import {budgetRoutes} from './finance/budget-routes'
import {postgresBudgets} from './finance/postgres-budget'
import {cashRoutes} from './finance/cash-routes'
import {expenseRoutes} from './finance/expense-routes'
import {postgresReimbursements} from './finance/postgres-reimbursement'
import {postgresFinanceProof} from './finance/postgres-proof'
import {postgresCash} from './finance/postgres-cash'
import {attachmentStore} from './attachment-store'
import {teamCollaborationRoutes} from './team/routes'
import {postgresTeamCollaboration} from './team/postgres-collaboration'
import {teamCoreRoutes} from './team/core-routes'
import {postgresTeamCore} from './team/postgres-core'
import {runPostgresTeamReminders} from './team/postgres-reminders'
import {teamAttachmentRoutes} from './team/attachment-routes'
import {postgresAttachments} from './team/postgres-attachments'

type Client = ReturnType<typeof openHyperdrivePostgres>
export interface PostgresStagingBindings extends WorkerBindings {
  AYN_HYPERDRIVE?: {connectionString:string}
  AYN_PUSH_HYPERDRIVE?: {connectionString:string}
  ENABLE_POSTGRES_STAGING_GOOGLE?: string
  ASSETS?: {fetch(request:Request):Promise<Response>}
}

const privateHeaders = {'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'}
const unavailable = () => Response.json({error:{code:'unavailable'}},{status:503,headers:privateHeaders})

/** Synthetic staging slice for PostgreSQL routes with full repository and access coverage. */
export function createPostgresStaging(
  verify = createAccessVerifier(),
  connect = openHyperdrivePostgres,
  googleFetch:typeof fetch = fetch,
  storageFetch?:typeof fetch,
  profile:'development'|'production'='development',
  localFeatures:{gisFixtureReads?:boolean;googleAllDayImports?:boolean;googleTimedRecurrence?:boolean;googleRecurringImports?:boolean;googleRecurringDayImports?:boolean;passiveArchiveGateway?:boolean}={},
) {
  // Internal maps attach runtime objects to the binding snapshot of one request only.
  const requests = new WeakMap<WorkerBindings,{client:Client;requestURL:URL;sessionToken?:string;identity:NonNullable<Awaited<ReturnType<typeof verify>>>}>()
  function database(env:WorkerBindings) {
    const client = requests.get(env)?.client
    if (!client) throw new Error('PostgreSQL request binding is required')
    return client
  }
  const scopedDatabase=(env:WorkerBindings,mandate?:string)=>{
    const request=requests.get(env)
    if (!request) throw new Error('PostgreSQL request binding is required')
    return scopePostgres(request.client,request.identity.subject,request.sessionToken,mandate)
  }
  const requestIdentity:typeof verify = async (_assertion,env)=>requests.get(env)?.identity

  const app = new Hono<{Bindings:WorkerBindings}>()
  app.use('*',async (context,next)=>{
    const request=requests.get(context.env)
    if (request) request.sessionToken=sessionId(context)
    for (const [name,value] of Object.entries(privateHeaders)) context.header(name,value)
    await next()
  })
  app.get(HEALTH_PATH,context=>context.json({status:'ok',appName:validateEnv(context.env).appName}))
  app.route('/',accessRoutes(requestIdentity,env=>{
    const db = database(env)
    return {...postgresSessions(db),acceptInvitation:postgresInvitationAcceptance(db)}
  }))
  // Password sign-in stays out of production until staging has been verified.
  if (profile==='development') app.route('/',passwordRoutes(requestIdentity,env=>postgresPasswords(scopedDatabase(env))))
  app.route('/',delegationRoutes(requestIdentity,(env,identity,hash,mandate)=>{
    const repository=postgresDelegation(scopedDatabase(env,mandate),identity,hash,mandate)
    return {...repository,revoke:repository.revokeInvitation,async issueHandover(id,input){
      const invitation=await repository.issueHandover(id,input)
      if (invitation) return {outcome:'issued',invitation}
      return {outcome:await repository.canManageChild(id)?'conflict':'not_found'}
    }}
  }))
  app.route('/',notificationRoutes(requestIdentity,(env,identity,hash)=>{
    const inbox = postgresNotifications(scopedDatabase(env),identity,hash,true)
    return {list:inbox.list,async markRead(id){
      const readAt = await inbox.markRead(id)
      return readAt===null ? null : {readAt}
    }}
  }))
  app.route('/',agendaRoutes(requestIdentity,(env,identity,hash,workspace)=>postgresAgenda(database(env),identity,hash,workspace)))
  if (profile==='development') {
    app.route('/',agendaAnalyticsRoutes(requestIdentity,database))
    app.route('/',executiveBriefingRoutes(requestIdentity,database))
    const enableV33=(env:WorkerBindings)=>env.ENABLE_POSTGRES_STAGING_V33==='true'
    app.route('/',v33CapabilityRoutes(requestIdentity,database,enableV33))
    app.route('/',approvalTaskFollowUpRoutes(requestIdentity,scopedDatabase,env=>env.ENABLE_POSTGRES_STAGING_APPROVAL_FOLLOW_UP==='true'))
    app.route('/',campaignRuntimeRoutes(requestIdentity,(env,_identity,_hash,mandate)=>
      postgresCampaignRegister(scopedDatabase(env,mandate)),enableV33))
    app.route('/',catalogGisRoutes(requestIdentity,database,enableV33))
    app.route('/',gisGeometryRoutes(requestIdentity,database,
      env=>enableV33(env)&&env.ENABLE_POSTGRES_STAGING_GIS_GEOMETRY==='true',
      env=>enableV33(env)&&env.ENABLE_POSTGRES_STAGING_GIS_GEOMETRY==='true'
        &&env.ENABLE_POSTGRES_STAGING_GIS_GEOMETRY_INGEST==='true'))
    app.route('/',gisRegistryRoutes(requestIdentity,database,env=>
      enableV33(env)&&env.ENABLE_POSTGRES_STAGING_GIS_GEOMETRY==='true'))
    app.route('/',gisRegistryCommandRoutes(requestIdentity,database,env=>
      enableV33(env)&&env.ENABLE_POSTGRES_STAGING_GIS_GEOMETRY==='true'
        &&env.ENABLE_POSTGRES_STAGING_GIS_REGISTRY_WRITE==='true'))
    if(localFeatures.gisFixtureReads===true)app.route('/',versionedGisFixtureRoutes(
      requestIdentity,scopedDatabase,true,
    ))
    app.route('/',annualCashRoutes(requestIdentity,scopedDatabase,enableV33))
    app.route('/',annualPoraCoverageRoutes(requestIdentity,database,enableV33))
    app.route('/',nativeSnapshotReadinessRoutes(requestIdentity,database,enableV33))
    app.route('/',catalogObservationRoutes(requestIdentity,database,env=>
      enableV33(env)&&env.ENABLE_POSTGRES_STAGING_GIS_OBSERVATIONS==='true'))
    app.route('/',annualAgendaRuntimeRoutes(requestIdentity,database,enableV33))
    app.route('/',annualAgendaComparisonRoutes(requestIdentity,database,enableV33))
    app.route('/',annualAgendaNativeDownloadRoutes(requestIdentity,database,enableV33))
    app.route('/',campaignRuntimeReconciliationRoutes(requestIdentity,database,enableV33))
    app.route('/',campaignRuntimeAreaCoverageRoutes(requestIdentity,database,enableV33))
    app.route('/',campaignRuntimePoraContextRoutes(requestIdentity,database,enableV33))
    app.route('/',campaignCatalogBindingRoutes(requestIdentity,database,env=>
      enableV33(env)&&env.ENABLE_POSTGRES_STAGING_CAMPAIGN_LOCATION_BINDING==='true'))
    app.route('/',campaignRuntimeSupersessionRoutes(requestIdentity,(env,_identity,_hash,mandate)=>
      postgresCampaignSupersession(scopedDatabase(env,mandate)),enableV33))
    app.route('/',campaignRuntimeSourceLinksRoutes(requestIdentity,(env,_identity,_hash,mandate)=>
      postgresCampaignSourceLinks(scopedDatabase(env,mandate)),enableV33))
  }
  const allDayEnabled=profile==='development'&&localFeatures.googleAllDayImports===true
  const recurringDayEnabled=profile==='development'&&localFeatures.googleRecurringDayImports===true
  if(allDayEnabled||recurringDayEnabled)app.route('/',googleAllDayImportRehearsal(requestIdentity,database,env=>env.GOOGLE_ALLOWED_CALENDAR_ID))
  app.route('/',googleRoutes(requestIdentity,googleFetch,{
    connection:(env,identity,hash)=>postgresGoogle(database(env),identity,hash),
    imports:(env,identity,hash,workspace,calendarPin)=>{
      const url=requests.get(env)?.requestURL
      const collect=allDayEnabled&&url?.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)
      return postgresGoogleImport(database(env),identity,hash,workspace,calendarPin,collect)
    },
  },{
    timedRecurrencePreview:profile==='development'&&(localFeatures.googleTimedRecurrence===true||localFeatures.googleRecurringImports===true),
    ...(profile==='development'&&localFeatures.googleRecurringImports===true
      ?{recurringImport:(env:WorkerBindings)=>recurringImportStore(database(env))}:{}),
    ...(recurringDayEnabled?{recurringDayImport:(env:WorkerBindings)=>recurringImportStore(database(env))}:{}),
  }))
  app.route('/',agendaSyncRoutes(requestIdentity,googleFetch,{
    access:(env,identity,hash,workspace)=>postgresAgendaSyncAccess(database(env),identity,hash,workspace),
    jobs:env=>postgresAgendaSyncJobs(database(env)),
  }))
  app.route('/',teamCollaborationRoutes(requestIdentity,(env,identity,hash,mandate)=>postgresTeamCollaboration(scopedDatabase(env,mandate),identity,hash,mandate)))
  app.route('/',approvalRoutes(requestIdentity,(env,identity,hash,mandate)=>postgresApprovals(scopedDatabase(env,mandate),identity,hash,mandate)))
  app.route('/',secretariatLetterRoutes(requestIdentity,(env,identity,hash,mandate)=>postgresLetters(scopedDatabase(env,mandate),identity,hash,mandate)))
  app.route('/',secretariatDocumentRoutes(requestIdentity,(env,identity,hash,mandate)=>postgresDocuments(scopedDatabase(env,mandate),identity,hash,mandate)))
  app.route('/',poraReportRoutes(requestIdentity,(env,_identity,_hash,mandate)=>postgresPoraReport(scopedDatabase(env,mandate))))
  app.route('/',poraRoutes(requestIdentity,(env,identity,hash,mandate)=>{
    const db=scopedDatabase(env,mandate)
    return {pora:postgresPoraEvents(db,identity,hash,mandate),committee:postgresCommittee(db,identity,hash,mandate),
      delegation:postgresDelegation(db,identity,hash,mandate)}
  }))
  app.route('/',budgetRoutes(requestIdentity,(env,_identity,_hash,mandate)=>postgresBudgets(scopedDatabase(env,mandate))))
  app.route('/',cashRoutes(requestIdentity,(env,_identity,_hash,mandate)=>postgresCash(scopedDatabase(env,mandate))))
  app.route('/',expenseRoutes(requestIdentity,(env,_identity,_hash,mandate)=>{
    const db=scopedDatabase(env,mandate)
    const bucket=env.ATTACHMENT_PROVIDER==='supabase'&&env.SUPABASE_STORAGE_SECRET_KEY
      ?attachmentStore(env,storageFetch):undefined
    return {claims:postgresReimbursements(db),proof:postgresFinanceProof(db,bucket)}
  }))
  app.route('/',teamCoreRoutes(requestIdentity,(env,identity,hash,mandate)=>postgresTeamCore(scopedDatabase(env,mandate),identity,hash,mandate)))
  app.route('/',teamAttachmentRoutes(requestIdentity,(env,identity,hash,mandate)=>{
    const bucket=env.ATTACHMENT_PROVIDER==='supabase'&&env.SUPABASE_STORAGE_SECRET_KEY
      ?attachmentStore(env,storageFetch):undefined
    return postgresAttachments(scopedDatabase(env,mandate),[hash,identity.subject,identity.email,mandate],bucket)
  }))
  const archiveBucket=(env:WorkerBindings)=>env.ATTACHMENT_PROVIDER==='supabase'&&env.SUPABASE_STORAGE_SECRET_KEY
    ?attachmentStore(env,storageFetch):undefined
  const legacyArchive=new Hono<{Bindings:WorkerBindings}>()
  legacyArchive.route('/',archiveRoutes(requestIdentity,(env,_identity,_hash,mandate,kind)=>
    postgresArchive(scopedDatabase(env,mandate),kind,archiveBucket(env))))
  if(profile==='development'){
    // Passive gateway: local flag, or the staging Worker binding. Production never reaches this branch.
    const passiveArchive=new Hono<{Bindings:WorkerBindings}>()
    passiveArchive.route('/',passiveArchiveRoutes(requestIdentity,database,archiveBucket))
    const choose=(env:WorkerBindings)=>localFeatures.passiveArchiveGateway===true||env.ENABLE_PASSIVE_ARCHIVE_GATEWAY==='true'?passiveArchive:legacyArchive
    const dispatch=async(c:Context<{Bindings:WorkerBindings}>)=>{
      let ctx:Parameters<typeof legacyArchive.fetch>[2]
      try{ctx=c.executionCtx}catch{ctx=undefined}
      return choose(c.env).fetch(c.req.raw,c.env,ctx)
    }
    for(const base of ['/api/v1/secretariat/:mandateId/documents/:id/attachments','/api/v1/pora/:mandateId/events/:id/report/attachments']){
      app.all(base,dispatch)
      app.all(base+'/*',dispatch)
    }
  } else app.route('/',legacyArchive)
  app.route('/',cmsRoutes(requestIdentity,(env,_identity,_hash,mandate)=>postgresCms(scopedDatabase(env,mandate))))
  app.route('/',commerceDemoRoutes(requestIdentity,(env,_identity,_hash,mandate)=>postgresCommerce(scopedDatabase(env,mandate))))
  app.route('/',pushDemoRoutes(requestIdentity,env=>postgresPushRepository(scopedDatabase(env))))
  app.notFound(()=>unavailable())
  app.onError(()=>unavailable())

  return {
    scheduled(_event:ScheduledController,env:PostgresStagingBindings,context:ExecutionContext) {
      if (profile!=='development'||env.APP_MODE!=='development'||env.DB||env.TASK_ATTACHMENTS||!env.AYN_HYPERDRIVE) return
      validateEnv(env)
      const db=connect(env.AYN_HYPERDRIVE)
      context.waitUntil(runPostgresTeamReminders(db).finally(()=>db.close()))
      const google = env.ENABLE_POSTGRES_STAGING_GOOGLE==='true'
        ?googleSettings(env,POSTGRES_STAGING_ORIGIN):undefined
      if (google) {
        const sync=connect(env.AYN_HYPERDRIVE)
        context.waitUntil(runAgendaSyncBatch(postgresAgendaSyncJobs(sync),google,googleFetch).finally(()=>sync.close()))
      }
      if (pushSimulationEnabled(env) && (env.ENABLE_WEB_PUSH_TRANSPORT!=='true'||stagingPushUatDeadline(env))
        && env.AYN_PUSH_HYPERDRIVE
        && env.AYN_PUSH_HYPERDRIVE.connectionString!==env.AYN_HYPERDRIVE.connectionString) {
        const runner=connect(env.AYN_PUSH_HYPERDRIVE)
        context.waitUntil(runPostgresPushSimulation(runner,env).finally(()=>runner.close()))
      }
    },
    async fetch(request:Request,env:PostgresStagingBindings & PostgresProductionBindings,context?:ExecutionContext):Promise<Response> {
      if (env.APP_MODE!==profile || env.DB || env.TASK_ATTACHMENTS || !env.AYN_HYPERDRIVE) return unavailable()
      if (profile==='production' && !productionEnvironment(env, new URL(request.url).origin)) return unavailable()
      let client:Client|undefined
      const bindings = {...env}
      try {
        validateEnv(bindings)
        const identity = await verify(request.headers.get('Cf-Access-Jwt-Assertion')??undefined,bindings)
        if (!identity) return Response.json({error:{code:'unauthorized'}},{status:401,headers:privateHeaders})
        const path=new URL(request.url).pathname
        if (env.ASSETS && path!=='/api' && !path.startsWith('/api/')) {
          if (request.method!=='GET' && request.method!=='HEAD') {
            return new Response(null,{status:405,headers:{...privateHeaders,Allow:'GET, HEAD'}})
          }
          const asset=await env.ASSETS.fetch(request)
          const headers=new Headers(asset.headers)
          for (const [key,value] of Object.entries(privateHeaders)) headers.set(key,value)
          return new Response(asset.body,{status:asset.status,statusText:asset.statusText,headers})
        }
        client = connect(env.AYN_HYPERDRIVE)
        requests.set(bindings,{client,identity,requestURL:new URL(request.url)})
        return await app.fetch(request,bindings,context)
      } catch {
        return unavailable()
      } finally {
        requests.delete(bindings)
        await client?.close().catch(()=>{})
      }
    },
  }
}

export default createPostgresStaging()
