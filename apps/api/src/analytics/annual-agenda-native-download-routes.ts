import {Hono} from 'hono'
import {workspaceId} from '../../../../packages/contracts/src/agenda'
import {annualAgendaDownloadFormat,annualAgendaManifestResponse} from '../../../../packages/contracts/src/annual-agenda-download'
import {annualAgendaArtifactId,annualAgendaArtifactScope} from '../../../../packages/contracts/src/annual-agenda-runtime'
import {accessIdentityAuth,sameOrigin,sessionId} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'
import {scopePostgres} from '../postgres/request-scope'
import {renderSealedAnnualAgenda} from './annual-agenda-runtime-export'

const archivePath='/api/v1/workspaces/:workspaceId/analytics/annual-agenda/:artifactId'
const path=archivePath+'/download/:format'
const manifestPath=archivePath+'/manifest'
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'} as const
const missing={error:{code:'not_found'}} as const
type Archive={year:number;captured_at:string|Date;finalized_at:string|Date;requested_at:string|Date;reviewed_at:string|Date;month_counts:number[]}
type Db=QueryClient&TransactionClient
const actorSql=`WITH actor AS (
  SELECT a.id,a.subject,a.workspace_id FROM ayn_office.annual_agenda_actor() a
  JOIN ayn_office.identities i ON i.subject=a.subject
  WHERE a.workspace_id=$1 AND i.email=$3
)`

/** The feature stays dark unless the validated staging profile opts in. */
export function annualAgendaNativeDownloadRoutes(
  verify:AccessVerifier,database:(env:WorkerBindings)=>Db,enabled:(env:WorkerBindings)=>boolean=()=>false,
) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,headers))
  app.notFound(c=>c.json(missing,404,headers))
  app.on(['GET','POST'],[manifestPath,path],async c=>{
    const download=c.req.method==='POST'
    if(download!==Boolean(c.req.param('format')))return c.json(missing,404,headers)
    if(c.env.APP_MODE!=='development'||!enabled(c.env))return c.json(missing,404,headers)
    if(download&&!sameOrigin(c))return c.json({error:{code:'forbidden'}},403,headers)
    const token=sessionId(c),access=token&&await session(c)
    if(!access||!token)return c.json({error:{code:'unauthorized'}},401,headers)
    const w=workspaceId.safeParse(c.req.param('workspaceId'))
    const id=annualAgendaArtifactId.safeParse(c.req.param('artifactId'))
    const format=download?annualAgendaDownloadFormat.safeParse(c.req.param('format')):undefined
    const params=new URL(c.req.url).searchParams
    const scope=annualAgendaArtifactScope.safeParse(Object.fromEntries(params))
    if(!w.success||!id.success||(format&&!format.success)||!scope.success||params.size!==1||c.req.raw.body!==null)
      return c.json({error:{code:'invalid_request'}},400,headers)

    const scoped=scopePostgres(database(c.env),access.identity.subject,token,scope.data.mandateId)
    const keys=[w.data,id.data,access.identity.email]
    const {rows:[stored]}=await scoped.query<Archive>(actorSql+`
      SELECT f.year,d.captured_at,f.finalized_at,q.requested_at,r.reviewed_at,d.month_counts
      FROM actor a JOIN ayn_office.annual_agenda_finals f ON f.workspace_id=a.workspace_id AND f.artifact_id=$2
      JOIN ayn_office.annual_agenda_drafts d ON d.workspace_id=f.workspace_id AND d.artifact_id=f.artifact_id AND d.year=f.year
      JOIN ayn_office.annual_agenda_reviews r ON r.workspace_id=f.workspace_id AND r.artifact_id=f.artifact_id
      JOIN ayn_office.annual_agenda_review_requests q ON q.workspace_id=f.workspace_id AND q.artifact_id=f.artifact_id
      WHERE r.decision='approve' AND r.reviewer_subject<>d.creator_subject
        AND d.captured_at>=make_timestamptz(d.year+1,1,1,0,0,0,'Asia/Jakarta')
        AND f.finalized_at>=r.reviewed_at AND r.reviewed_at>=q.requested_at AND q.requested_at>=d.captured_at
    `,keys)
    if(!stored)return c.json(missing,404,headers)
    const monthly=stored.month_counts
    if(monthly.length!==12)throw new Error('Unexpected Annual Agenda month count')
    const quarterly=Array.from({length:4},(_,i)=>monthly.slice(i*3,i*3+3).reduce((a,b)=>a+b,0))
    const archive=annualAgendaManifestResponse.parse({
      artifactId:id.data,year:stored.year,source:'native_office_agenda_at_capture',timezone:'Asia/Jakarta',
      fromInclusive:stored.year+'-01-01',toExclusive:(stored.year+1)+'-01-01',
      definitionVersion:'agenda-scheduled-wib-start-v1',
      capturedAt:new Date(stored.captured_at).toISOString(),reviewRequestedAt:new Date(stored.requested_at).toISOString(),
      approvedAt:new Date(stored.reviewed_at).toISOString(),finalizedAt:new Date(stored.finalized_at).toISOString(),
      approvedByRole:'owner',separationOfDuties:true,monthly,quarterly,annual:quarterly.reduce((a,b)=>a+b,0),
      sourceRecordVersions:'not_recorded',geographicBoundary:'not_applicable',kpi:'not_applicable',
      attachments:'not_included',lateDataPolicy:'final_not_recomputed',downloadAudit:'preparation_required_not_receipt',
    })
    if(!format)return c.json(archive,200,headers)
    const file=await renderSealedAnnualAgenda(archive,format.data)
    if(!file)return c.json({error:{code:'unavailable'}},503,headers)
    // Render outside the transaction; recheck session and exact native final
    // under RLS immediately before recording the prepared response.
    const appended=await scoped.query(actorSql+`
      INSERT INTO ayn_office.annual_agenda_download_audit(workspace_id,artifact_id,actor_subject,mandate_id,format)
      SELECT a.workspace_id,f.artifact_id,a.subject,a.id,$4
      FROM actor a JOIN ayn_office.annual_agenda_finals f ON f.workspace_id=a.workspace_id AND f.artifact_id=$2
      RETURNING 1
    `,[...keys,format.data])
    if(appended.rows.length!==1)return c.json(missing,404,headers)
    return c.body(new Uint8Array(file.bytes),200,{
      ...headers,'Content-Type':file.contentType,'Content-Disposition':`attachment; filename="${file.filename}"`,
    })
  })
  return app
}
