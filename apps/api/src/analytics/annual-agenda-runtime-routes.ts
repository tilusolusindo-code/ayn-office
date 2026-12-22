import {Hono} from 'hono'
import {bodyLimit} from 'hono/body-limit'
import {workspaceId} from '../../../../packages/contracts/src/agenda'
import {annualAgendaArtifactId,annualAgendaArtifactCommand,annualAgendaArtifactResponse,annualAgendaArtifactScope,annualAgendaRuntimeListQuery,annualAgendaRuntimeListResponse} from '../../../../packages/contracts/src/annual-agenda-runtime'
import {accessIdentityAuth,sameOrigin,sessionId} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'
import {scopePostgres} from '../postgres/request-scope'
import {annualAgendaEvidence} from './annual-agenda-evidence'
import {annualAgendaSealPredicate} from './annual-agenda-seal'

const listPath='/api/v1/workspaces/:workspaceId/analytics/annual-agenda'
const path=listPath+'/:artifactId'
const privateHeaders={'Cache-Control':'no-store'}
type Db=QueryClient&TransactionClient
type Read={id:string;year:number;captured_at:string|Date;closed:boolean;month_counts:number[];
  state:'draft'|'review_requested'|'returned'|'approved'|'final'; finalized_at:string|Date|null}
type ListRead=Read&{creator_subject:string;creator_mandate_id:string;reviewer_subject:string|null;reviewer_mandate_id:string|null;year_final:boolean}
const toResponse=(r:Read)=>({
  id:r.id,year:r.year,source:'native_office_agenda_at_capture' as const,timezone:'Asia/Jakarta' as const,
  capturedAt:new Date(r.captured_at).toISOString(),closedAtCapture:r.closed,monthly:r.month_counts,
  state:r.state,finalizedAt:r.finalized_at===null?null:new Date(r.finalized_at).toISOString(),
})
const draftSelect=`
  SELECT d.artifact_id AS id,d.year,d.captured_at,d.month_counts,
    d.captured_at>=make_timestamptz(d.year+1,1,1,0,0,0,'Asia/Jakarta') AS closed,
    CASE WHEN f.artifact_id IS NOT NULL THEN 'final' WHEN r.decision='approve' THEN 'approved'
         WHEN r.decision='return' THEN 'returned' WHEN q.artifact_id IS NOT NULL THEN 'review_requested'
         ELSE 'draft' END AS state,f.finalized_at,
    d.creator_subject,d.creator_mandate_id,r.reviewer_subject,r.reviewer_mandate_id,
    EXISTS (SELECT 1 FROM ayn_office.annual_agenda_finals y WHERE y.workspace_id=d.workspace_id AND y.year=d.year) AS year_final
  FROM ayn_office.annual_agenda_drafts d
  LEFT JOIN ayn_office.annual_agenda_review_requests q USING (workspace_id,artifact_id)
  LEFT JOIN ayn_office.annual_agenda_reviews r USING (workspace_id,artifact_id)
  LEFT JOIN ayn_office.annual_agenda_finals f USING (workspace_id,artifact_id)
  WHERE d.workspace_id=$1
    AND (f.artifact_id IS NULL OR (f.year=d.year AND ${annualAgendaSealPredicate}) IS TRUE)`
const actorQuery=`SELECT a.id,a.subject,a.role FROM ayn_office.annual_agenda_actor() a
  JOIN ayn_office.identities i ON i.subject=a.subject WHERE a.workspace_id=$1 AND i.email=$2`

/** Explicit capability on the PostgreSQL staging profile; no fixture schema, automatic job or live provider. */
export function annualAgendaRuntimeRoutes(
  verify:AccessVerifier,database:(env:WorkerBindings)=>Db,enabled:(env:WorkerBindings)=>boolean=()=>false,
) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,privateHeaders))
  app.get(listPath,async c=>{
    c.header('Cache-Control','no-store')
    if(c.env.APP_MODE!=='development'||!enabled(c.env))return c.json({error:{code:'not_found'}},404)
    const token=sessionId(c),access=token&&await session(c)
    if(!access||!token)return c.json({error:{code:'unauthorized'}},401)
    const workspace=workspaceId.safeParse(c.req.param('workspaceId'))
    const params=new URL(c.req.url).searchParams
    const scope=annualAgendaRuntimeListQuery.safeParse(Object.fromEntries(params))
    if(!workspace.success||!scope.success||params.size!==new Set(params.keys()).size)return c.json({error:{code:'invalid_request'}},400)
    return scopePostgres(database(c.env),access.identity.subject,token,scope.data.mandateId).transaction(async tx=>{
      const {rows:[a]}=await tx.query<{id:string;subject:string;role:'owner'|'assistant'}>(actorQuery,[workspace.data,access.identity.email])
      if(!a)return c.json({error:{code:'not_found'}},404)
      const {year,state,after,paged}=scope.data
      // Resolve the cursor inside the authorized workspace, even if its status changed. The DB
      // retains the full timestamp precision even when several captures tie.
      const {rows}=await tx.query<ListRead>(`
        SELECT * FROM (${draftSelect}) AS drafts
        WHERE ($2::int IS NULL OR year=$2) AND ($3::text IS NULL OR state=$3)
          AND ($4::text IS NULL OR (captured_at,id COLLATE "C") < (
            SELECT d.captured_at,d.artifact_id COLLATE "C" FROM ayn_office.annual_agenda_drafts d
            WHERE d.workspace_id=$1 AND d.artifact_id=$4
          ))
        ORDER BY captured_at DESC,id COLLATE "C" DESC LIMIT 21`,
      [workspace.data,year??null,state??null,after??null])
      const entries=rows.slice(0,20).map(r=>({...toResponse(r),
        allowedActions:r.state==='draft'&&r.creator_subject===a.subject&&r.creator_mandate_id===a.id?['request_review']
          :r.state==='review_requested'&&a.role==='owner'&&r.creator_subject!==a.subject?['review']
          :r.state==='approved'&&r.closed&&!r.year_final&&a.role==='owner'&&r.reviewer_subject===a.subject&&r.reviewer_mandate_id===a.id?['finalize']:[],
      }))
      const hasMore=rows.length>20
      return c.json(annualAgendaRuntimeListResponse.parse({entries,hasMore,role:a.role,
        ...(paged?{next:hasMore?entries.at(-1)?.id:null}:{}),
      }))
    })
  })
  app.get(path+'/evidence',async c=>{
    const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
    if(c.env.APP_MODE!=='development'||!enabled(c.env))return c.json({error:{code:'not_found'}},404,headers)
    const token=sessionId(c),access=token&&await session(c)
    if(!token||!access)return c.json({error:{code:'unauthorized'}},401,headers)
    const w=workspaceId.safeParse(c.req.param('workspaceId'))
    const id=annualAgendaArtifactId.safeParse(c.req.param('artifactId'))
    const params=new URL(c.req.url).searchParams
    const q=annualAgendaArtifactScope.safeParse(Object.fromEntries(params))
    if(!w.success||!id.success||!q.success||params.size!==1)
      return c.json({error:{code:'invalid_request'}},400,headers)
    const db=scopePostgres(database(c.env),access.identity.subject,token,q.data.mandateId)
    const evidence=await annualAgendaEvidence(db,w.data,access.identity.email,id.data)
    return evidence?c.json(evidence,200,headers):c.json({error:{code:'not_found'}},404,headers)
  })
  app.on(['GET','POST'],path,async(c,next)=>{
    c.header('Cache-Control','no-store')
    if(c.env.APP_MODE!=='development'||!enabled(c.env))return c.json({error:{code:'not_found'}},404)
    if(c.req.method==='POST'&&!sameOrigin(c))return c.json({error:{code:'forbidden'}},403)
    await next()
  },bodyLimit({maxSize:2048,onError:c=>c.json({error:{code:'invalid_request'}},413)}),async c=>{
    const token=sessionId(c)
    const access=token&&await session(c)
    if(!access||!token)return c.json({error:{code:'unauthorized'}},401)
    const w=workspaceId.safeParse(c.req.param('workspaceId'))
    const id=annualAgendaArtifactId.safeParse(c.req.param('artifactId'))
    const params=new URL(c.req.url).searchParams
    const query=annualAgendaArtifactScope.safeParse(Object.fromEntries(params))
    if(!w.success||!id.success||!query.success||params.size!==1)
      return c.json({error:{code:'invalid_request'}},400)
    const write=c.req.method==='POST'
    if(write&&c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()!=='application/json')
      return c.json({error:{code:'invalid_request'}},415)
    const body=write?annualAgendaArtifactCommand.safeParse(await c.req.json().catch(()=>null)):undefined
    if(body&&!body.success)return c.json({error:{code:'invalid_request'}},400)

    const db=scopePostgres(database(c.env),access.identity.subject,token,query.data.mandateId)
    return db.transaction(async tx=>{
      const {rows:[a]}=await tx.query<{id:string;subject:string;role:string}>(actorQuery,[w.data,access.identity.email])
      if(!a)return c.json({error:{code:'not_found'}},404)
      if(!body){
        const {rows:[r]}=await tx.query<Read>(draftSelect+' AND d.artifact_id=$2',[w.data,id.data])
        if(!r)return c.json({error:{code:'not_found'}},404)
        return c.json(annualAgendaArtifactResponse.parse(toResponse(r)))
      }
      if(!body.success)return c.json({error:{code:'invalid_request'}},400)
      const base=[w.data,id.data]
      const cmd=body.data
      if(cmd.action==='capture'){
        const capture=[...base,cmd.year,a.subject,a.id]
        const inserted=await tx.query(`
          INSERT INTO ayn_office.annual_agenda_drafts(workspace_id,artifact_id,year,creator_subject,creator_mandate_id)
          SELECT $1,$2,$3::int,$4,$5 WHERE $3::int<=EXTRACT(YEAR FROM statement_timestamp() AT TIME ZONE 'Asia/Jakarta')
          ON CONFLICT DO NOTHING RETURNING artifact_id`,capture)
        if(inserted.rows.length===1)return c.body(null,204)
        // A separate statement sees the committed winner of a concurrent insert.
        const replay=await tx.query(`
          SELECT 1 FROM ayn_office.annual_agenda_drafts
          WHERE workspace_id=$1 AND artifact_id=$2 AND year=$3 AND creator_subject=$4 AND creator_mandate_id=$5`,capture)
        return replay.rows.length===1?c.body(null,204):c.json({error:{code:'conflict'}},409)
      }
      const op=cmd.action==='request_review'?await tx.query(`
        INSERT INTO ayn_office.annual_agenda_review_requests(workspace_id,artifact_id)
        SELECT d.workspace_id,d.artifact_id FROM ayn_office.annual_agenda_drafts d
        WHERE d.workspace_id=$1 AND d.artifact_id=$2 AND d.creator_subject=$3 AND d.creator_mandate_id=$4
        ON CONFLICT DO NOTHING RETURNING artifact_id`,[...base,a.subject,a.id])
      :a.role!=='owner'?null:cmd.action==='review'?await tx.query(`
        INSERT INTO ayn_office.annual_agenda_reviews(workspace_id,artifact_id,reviewer_subject,reviewer_mandate_id,decision)
        SELECT d.workspace_id,d.artifact_id,$3,$4,$5 FROM ayn_office.annual_agenda_drafts d
        JOIN ayn_office.annual_agenda_review_requests r USING (workspace_id,artifact_id)
        WHERE d.workspace_id=$1 AND d.artifact_id=$2 AND d.creator_subject<>$3
        ON CONFLICT DO NOTHING RETURNING artifact_id`,[...base,a.subject,a.id,cmd.decision])
      :await tx.query(`
        INSERT INTO ayn_office.annual_agenda_finals(workspace_id,artifact_id,year)
        SELECT d.workspace_id,d.artifact_id,d.year FROM ayn_office.annual_agenda_drafts d
        JOIN ayn_office.annual_agenda_reviews r USING (workspace_id,artifact_id)
        WHERE d.workspace_id=$1 AND d.artifact_id=$2 AND r.reviewer_subject=$3 AND r.reviewer_mandate_id=$4 AND r.decision='approve'
          AND d.captured_at>=make_timestamptz(d.year+1,1,1,0,0,0,'Asia/Jakarta')
        ON CONFLICT DO NOTHING RETURNING artifact_id`,[...base,a.subject,a.id])
      if(!op)return c.json({error:{code:'not_found'}},404)
      return op.rows.length===1?c.body(null,204):c.json({error:{code:'conflict'}},409)
    })
  })
  return app
}
