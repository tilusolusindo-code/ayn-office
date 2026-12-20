import {API_V1,workspaceId} from '@ayn/contracts'
import {Hono} from 'hono'
import {accessIdentityAuth,sameOrigin} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient} from '../access/postgres-delegation'
import {postgresAgendaActor} from '../agenda/postgres-agenda'
import type {WorkerBindings} from '../env'
import {exportAnnualExecutiveArtifactPdfFixture} from './annual-executive-artifacts-pdf'
import {exportAnnualExecutiveArtifactXlsxFixture} from './annual-executive-artifacts-xlsx'

const routes={pdf:exportAnnualExecutiveArtifactPdfFixture,xlsx:exportAnnualExecutiveArtifactXlsxFixture}
const headers={'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff'} as const

/** In-process fixture only. POST is same-origin because preparing a response appends an audit record.
 * Audit records preparation, not a claim that the client received or opened the bytes. */
export function annualExecutiveDownloadFixtureRoutes(verify:AccessVerifier,database:(env:WorkerBindings)=>QueryClient,now=Date.now) {
  const router=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  const path=`${API_V1}/workspaces/:workspaceId/analytics/annual-executive-artifacts/:artifactId/download/:format`
  router.onError((_error,context)=>context.json({error:{code:'unavailable'}},503,headers))
  router.notFound(context=>context.json({error:{code:'not_found'}},404,headers))
  router.post(path,async context=>{
    const missing=()=>context.json({error:{code:'not_found'}},404,headers)
    if(context.env.APP_MODE!=='development')return missing()
    if(!sameOrigin(context))return context.json({error:{code:'forbidden'}},403,headers)
    const actor=await session(context)
    if(!actor)return context.json({error:{code:'unauthorized'}},401,headers)
    const scope=workspaceId.safeParse(context.req.param('workspaceId'))
    const artifact=context.req.param('artifactId')
    const format=context.req.param('format')
    if(!scope.success||!/^fixture-[a-z0-9-]{1,60}$/.test(artifact)||
      (format!=='pdf'&&format!=='xlsx')||new URL(context.req.url).searchParams.size||context.req.raw.body!==null)
      return context.json({error:{code:'invalid_request'}},400,headers)
    const db=database(context.env)
    const at=now()
    const file=await routes[format](db,actor.identity,actor.idHash,scope.data,artifact,()=>at)
    if(!file)return missing()
    // Re-check current session and workspace-level mandate after the renderer finishes. Deny on any audit failure.
    const audit=await db.query(postgresAgendaActor+`
      INSERT INTO ayn_analytics_rehearsal.annual_download_audit
        (workspace_id,artifact_id,actor_subject,requested_format,prepared_at_ms)
      SELECT f.workspace_id,f.artifact_id,actor.subject,$7,$6
      FROM actor JOIN ayn_analytics_rehearsal.annual_finals f ON f.workspace_id=$4 AND f.artifact_id=$5
      WHERE f.finalized_at_ms<=$6
      RETURNING 1
    `,[actor.idHash,actor.identity.subject,actor.identity.email,scope.data,artifact,at,format])
    if(audit.rows.length!==1)return missing()
    return context.body(new Uint8Array(file.bytes),200,{
      ...headers,'Content-Type':file.contentType,'Content-Disposition':`attachment; filename="${file.filename}"`,
    })
  })
  return router
}
