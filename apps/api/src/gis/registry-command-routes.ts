import {Hono} from 'hono'
import type {Context} from 'hono'
import {workspaceId} from '../../../../packages/contracts/src/agenda'
import {delegationId} from '../../../../packages/contracts/src/delegation'
import {
  gisArchiveDatasetRequest,gisArchiveDatasetResponse,
  gisCreateDatasetRequest,gisCreateDatasetResponse,
  gisDecideVersionRequest,gisDecideVersionResponse,
  gisGrantScopeRequest,gisGrantScopeResponse,
  gisRevokeScopeRequest,gisRevokeScopeResponse,
  gisRecordEvidenceRequest,gisRecordEvidenceResponse,
  gisSubmitVersionRequest,gisSubmitVersionResponse,
} from '../../../../packages/contracts/src/gis-registry'
import {accessIdentityAuth,sameOrigin,sessionId} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import type {WorkerBindings} from '../env'
import {scopePostgres} from '../postgres/request-scope'

type Db=QueryClient & TransactionClient
const base='/api/v1/workspaces/:workspaceId/gis/:mandateId/registry/datasets'
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}
const maxBytes=16*1024
/** Enum-restricted values only (lowercase letters and underscores), so no quoting is required. */
const pgTextArray=(items:readonly string[])=>'{'+items.join(',')+'}'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function boundedJSON(request:Request) {
  const declared=Number(request.headers.get('Content-Length')??0)
  if(Number.isFinite(declared)&&declared>maxBytes)return {overflow:true} as const
  const reader=request.body?.getReader()
  if(!reader)return {overflow:false,value:null} as const
  const chunks:Uint8Array[]=[];let size=0
  try {
    for(;;) {
      const {done,value}=await reader.read()
      if(done)break
      size+=value.byteLength
      if(size>maxBytes){void reader.cancel().catch(()=>undefined);return {overflow:true} as const}
      chunks.push(value)
    }
    const bytes=new Uint8Array(size);let offset=0
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
    return {overflow:false,value:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))} as const
  } catch {return {overflow:false,value:null} as const}
  finally {reader.releaseLock()}
}

function failure(c:Context<AccessEnv>,error:unknown) {
  const code=typeof error==='object'&&error&&'code' in error?String((error as {code:unknown}).code):''
  if(code==='42501')return c.json({error:{code:'forbidden'}},403,headers)
  if(code==='22023')return c.json({error:{code:'invalid_request'}},400,headers)
  if(code==='P0002')return c.json({error:{code:'not_found'}},404,headers)
  if(code==='23505'||code==='55000')return c.json({error:{code:'conflict'}},409,headers)
  return c.json({error:{code:'unavailable'}},503,headers)
}

/**
 * Owner-only Registry commands. Development-only and off by default behind a gate that is
 * separate from the read and geometry-ingest gates. Every write goes through the audited
 * SECURITY DEFINER functions of migration 0060; there is no direct table access and no delete.
 */
export function gisRegistryCommandRoutes(
  verify:AccessVerifier,database:(env:WorkerBindings)=>Db,writeEnabled:(env:WorkerBindings)=>boolean=()=>false,
) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  app.notFound(c=>c.json({error:{code:'not_found'}},404,headers))
  app.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,headers))

  async function prepare(c:Context<AccessEnv>) {
    if(c.env.APP_MODE!=='development'||!writeEnabled(c.env))return c.json({error:{code:'not_found'}},404,headers)
    const token=sessionId(c);const access=token&&await session(c)
    if(!token||!access)return c.json({error:{code:'unauthorized'}},401,headers)
    const workspace=workspaceId.safeParse(c.req.param('workspaceId'))
    const mandate=delegationId.safeParse(c.req.param('mandateId'))
    if(!workspace.success||!mandate.success)return c.json({error:{code:'not_found'}},404,headers)
    if(!sameOrigin(c))return c.json({error:{code:'forbidden'}},403,headers)
    if(new URL(c.req.url).searchParams.size||c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()!=='application/json')
      return c.json({error:{code:'invalid_request'}},400,headers)
    const input=await boundedJSON(c.req.raw)
    if(input.overflow)return c.json({error:{code:'payload_too_large'}},413,headers)
    return {workspaceId:workspace.data,mandateId:mandate.data,identity:access.identity,token,input:input.value}
  }

  /** One transaction: confirm the unscoped owner mandate, then run exactly one definer command. */
  async function runOwnerCommand<T>(
    c:Context<AccessEnv>,a:Exclude<Awaited<ReturnType<typeof prepare>>,Response>,
    command:(tx:QueryClient)=>Promise<T>,
  ) {
    const db=scopePostgres(database(c.env),a.identity.subject,a.token,a.mandateId)
    return db.transaction(async tx=>{
      const {rows}=await tx.query<{role:string;event_id:string|null;division_id:string|null}>(
        `SELECT a.role,a.event_id,a.division_id FROM ayn_office.staging_actor(true) a
         WHERE a.id=$1 AND a.workspace_id=$2`,[a.mandateId,a.workspaceId])
      const actor=rows[0]
      if(!actor)return 'not_found' as const
      if(actor.role!=='owner'||actor.event_id!==null||actor.division_id!==null)return 'forbidden' as const
      return command(tx)
    })
  }

  app.post(base,async c=>{
    const a=await prepare(c);if(a instanceof Response)return a
    const body=gisCreateDatasetRequest.safeParse(a.input)
    if(!body.success)return c.json({error:{code:'invalid_request'}},400,headers)
    try {
      const out=await runOwnerCommand(c,a,async tx=>{
        const {rows}=await tx.query<{result:string;dataset_id:string}>(
          `SELECT result,dataset_id::text FROM ayn_office.gis_create_dataset($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [a.workspaceId,body.data.datasetId,body.data.datasetKind,body.data.producerName,body.data.stewardName,
            body.data.sourcePortal,body.data.sourceItemId,body.data.title,body.data.sourceUrl])
        return rows[0]
      })
      if(out==='not_found')return c.json({error:{code:'not_found'}},404,headers)
      if(out==='forbidden')return c.json({error:{code:'forbidden'}},403,headers)
      const payload=gisCreateDatasetResponse.parse({result:out?.result,datasetId:out?.dataset_id})
      return c.json(payload,payload.result==='created'?201:200,headers)
    } catch(error){return failure(c,error)}
  })

  app.post(base+'/:datasetId/archive',async c=>{
    const a=await prepare(c);if(a instanceof Response)return a
    const dataset=c.req.param('datasetId')??''
    if(!uuid.test(dataset))return c.json({error:{code:'not_found'}},404,headers)
    const body=gisArchiveDatasetRequest.safeParse(a.input)
    if(!body.success)return c.json({error:{code:'invalid_request'}},400,headers)
    try {
      const out=await runOwnerCommand(c,a,async tx=>{
        const {rows}=await tx.query<{result:string;decision_id:string}>(
          `SELECT result,decision_id::text FROM ayn_office.gis_archive_dataset($1,$2,$3,$4)`,
          [a.workspaceId,dataset,body.data.requestId,body.data.reasonCode])
        return rows[0]
      })
      if(out==='not_found')return c.json({error:{code:'not_found'}},404,headers)
      if(out==='forbidden')return c.json({error:{code:'forbidden'}},403,headers)
      return c.json(gisArchiveDatasetResponse.parse({result:out?.result,decisionId:out?.decision_id}),200,headers)
    } catch(error){return failure(c,error)}
  })

  app.post(base+'/:datasetId/versions',async c=>{
    const a=await prepare(c);if(a instanceof Response)return a
    const dataset=c.req.param('datasetId')??''
    if(!uuid.test(dataset))return c.json({error:{code:'not_found'}},404,headers)
    const body=gisSubmitVersionRequest.safeParse(a.input)
    if(!body.success)return c.json({error:{code:'invalid_request'}},400,headers)
    const v=body.data
    try {
      const out=await runOwnerCommand(c,a,async tx=>{
        const {rows}=await tx.query<{result:string;decision_id:string}>(
          `SELECT result,decision_id::text FROM ayn_office.gis_submit_dataset_version(
            $1,$2,$3,$4,$5,$6::date,$7,$8,$9,$10,$11,$12,$13::timestamptz,$14::timestamptz,$15,$16,$17,
            $18::text[],$19::text[],$20,$21::date,$22::date,$23,$24,$25::integer,$26,$27,$28::integer,$29,$30)`,
          [a.workspaceId,dataset,v.versionId,v.requestId,v.sourceRelease,v.sourcePublishedAt,
            v.sourceArtifactUrl,v.sourceMetadataUrl,v.sourceItemIdSnapshot,v.producerNameSnapshot,
            v.stewardNameSnapshot,v.sourcePortalSnapshot,v.retrievedAt,v.metadataCheckedAt,
            v.licenseIdentifier,v.licenseUrl,v.reuseStatus,pgTextArray(v.permittedOperations),pgTextArray(v.intendedOperations),
            v.attributionText,v.validFrom,v.validUntil,v.crs,v.geometryFormat,v.featureCount,
            v.artifactSha256,v.normalizedSha256,v.electionYear,v.electoralLevel,v.reasonCode])
        return rows[0]
      })
      if(out==='not_found')return c.json({error:{code:'not_found'}},404,headers)
      if(out==='forbidden')return c.json({error:{code:'forbidden'}},403,headers)
      const payload=gisSubmitVersionResponse.parse({result:out?.result,decisionId:out?.decision_id})
      return c.json(payload,payload.result==='submitted'?201:200,headers)
    } catch(error){return failure(c,error)}
  })

  app.post(base+'/:datasetId/versions/:versionId/evidence',async c=>{
    const a=await prepare(c);if(a instanceof Response)return a
    const dataset=c.req.param('datasetId')??'',version=c.req.param('versionId')??''
    if(!uuid.test(dataset)||!uuid.test(version))return c.json({error:{code:'not_found'}},404,headers)
    const body=gisRecordEvidenceRequest.safeParse(a.input)
    if(!body.success)return c.json({error:{code:'invalid_request'}},400,headers)
    const e=body.data
    try {
      const out=await runOwnerCommand(c,a,async tx=>{
        const {rows}=await tx.query<{result:string;evidence_id:string}>(
          `SELECT result,evidence_id FROM ayn_office.gis_record_dataset_version_evidence($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [a.workspaceId,dataset,version,e.evidenceId,e.requestId,e.evidenceKind,e.evidenceUri,e.evidenceSha256,e.notes])
        return rows[0]
      })
      if(out==='not_found')return c.json({error:{code:'not_found'}},404,headers)
      if(out==='forbidden')return c.json({error:{code:'forbidden'}},403,headers)
      const payload=gisRecordEvidenceResponse.parse({result:out?.result,evidenceId:out?.evidence_id})
      return c.json(payload,payload.result==='recorded'?201:200,headers)
    } catch(error){return failure(c,error)}
  })

  app.post(base+'/:datasetId/versions/:versionId/decision',async c=>{
    const a=await prepare(c);if(a instanceof Response)return a
    const dataset=c.req.param('datasetId')??'',version=c.req.param('versionId')??''
    if(!uuid.test(dataset)||!uuid.test(version))return c.json({error:{code:'not_found'}},404,headers)
    const body=gisDecideVersionRequest.safeParse(a.input)
    if(!body.success)return c.json({error:{code:'invalid_request'}},400,headers)
    const d=body.data
    try {
      const out=await runOwnerCommand(c,a,async tx=>{
        const {rows}=await tx.query<{result:string;decision_id:string}>(
          `SELECT result,decision_id::text FROM ayn_office.gis_decide_dataset_version($1,$2,$3,$4,$5,$6,$7::jsonb)`,
          [a.workspaceId,dataset,version,d.requestId,d.action,d.reasonCode,JSON.stringify(d.evidenceRefs??{})])
        return rows[0]
      })
      if(out==='not_found')return c.json({error:{code:'not_found'}},404,headers)
      if(out==='forbidden')return c.json({error:{code:'forbidden'}},403,headers)
      const payload=gisDecideVersionResponse.parse({result:out?.result,decisionId:out?.decision_id})
      return c.json(payload,payload.result==='replayed'?200:201,headers)
    } catch(error){return failure(c,error)}
  })

  app.post(base+'/:datasetId/versions/:versionId/scope',async c=>{
    const a=await prepare(c);if(a instanceof Response)return a
    const dataset=c.req.param('datasetId')??'',version=c.req.param('versionId')??''
    if(!uuid.test(dataset)||!uuid.test(version))return c.json({error:{code:'not_found'}},404,headers)
    const body=gisGrantScopeRequest.safeParse(a.input)
    if(!body.success)return c.json({error:{code:'invalid_request'}},400,headers)
    const g=body.data
    try {
      const out=await runOwnerCommand(c,a,async tx=>{
        const {rows}=await tx.query<{result:string;event_id:string}>(
          `SELECT result,event_id::text FROM ayn_office.gis_grant_dataset_scope($1,$2,$3,$4,$5,$6,$7)`,
          [a.workspaceId,g.eventId,g.requestId,g.targetMandateId,dataset,version,g.reasonCode])
        return rows[0]
      })
      if(out==='not_found')return c.json({error:{code:'not_found'}},404,headers)
      if(out==='forbidden')return c.json({error:{code:'forbidden'}},403,headers)
      const payload=gisGrantScopeResponse.parse({result:out?.result,eventId:out?.event_id})
      return c.json(payload,payload.result==='granted'?201:200,headers)
    } catch(error){return failure(c,error)}
  })

  app.post(base+'/:datasetId/versions/:versionId/scope/:grantEventId/revoke',async c=>{
    const a=await prepare(c);if(a instanceof Response)return a
    const dataset=c.req.param('datasetId')??'',version=c.req.param('versionId')??'',grant=c.req.param('grantEventId')??''
    if(!uuid.test(dataset)||!uuid.test(version)||!uuid.test(grant))return c.json({error:{code:'not_found'}},404,headers)
    const body=gisRevokeScopeRequest.safeParse(a.input)
    if(!body.success)return c.json({error:{code:'invalid_request'}},400,headers)
    const r=body.data
    try {
      const out=await runOwnerCommand(c,a,async tx=>{
        const {rows}=await tx.query<{result:string;event_id:string}>(
          `SELECT result,event_id::text FROM ayn_office.gis_revoke_dataset_scope($1,$2,$3,$4,$5)`,
          [a.workspaceId,r.eventId,r.requestId,grant,r.reasonCode])
        return rows[0]
      })
      if(out==='not_found')return c.json({error:{code:'not_found'}},404,headers)
      if(out==='forbidden')return c.json({error:{code:'forbidden'}},403,headers)
      const payload=gisRevokeScopeResponse.parse({result:out?.result,eventId:out?.event_id})
      return c.json(payload,payload.result==='revoked'?201:200,headers)
    } catch(error){return failure(c,error)}
  })

  app.all(base+'/*',c=>c.json({error:{code:'not_found'}},404,headers))
  app.all(base,c=>c.json({error:{code:'not_found'}},404,headers))
  return app
}
