import {Hono} from 'hono'
import {bodyLimit} from 'hono/body-limit'
import {createMiddleware} from 'hono/factory'
import {archiveAttachmentId,delegationId} from '@ayn/contracts'
import {passiveArchiveHoldRequest,passiveArchiveHoldResponse,passiveArchiveQuery,passiveArchiveResealResponse,
  passiveArchiveUploadResponse} from '../../../../packages/contracts/src/passive-archive-gateway'
import {accessIdentityAuth,sameOrigin,sessionId} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {WorkerBindings,AttachmentBucket} from '../env'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import {scopePostgres} from '../postgres/request-scope'
import {passiveArchiveGateway} from './gateway'
import type {GatewayTarget} from './gateway'
import {PASSIVE_TEXT_MAX_BYTES} from './passive-policy'

type GatewayEnv=AccessEnv & {Variables:{target:GatewayTarget;gate:ReturnType<typeof passiveArchiveGateway>}}
const missing={error:{code:'not_found'}}
const invalid={error:{code:'invalid_request'}}
const unavailable={error:{code:'unavailable'}}
const passiveHeaders={
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Cross-Origin-Resource-Policy':'same-origin',
}

// This replaces the legacy archive HTTP endpoints on the opted-in local candidate.
// It is not mounted by default and depends on private AYN-only storage.
export function passiveArchiveRoutes(verify:AccessVerifier,database:(env:WorkerBindings)=>QueryClient & TransactionClient,
  bucket:(env:WorkerBindings)=>AttachmentBucket|undefined){
  const routes=new Hono<GatewayEnv>()
  const {session}=accessIdentityAuth(verify)
  const limit=bodyLimit({maxSize:PASSIVE_TEXT_MAX_BYTES+2048,onError:c=>c.json(invalid,413)})
  routes.onError((_error,c)=>c.json(unavailable,503,passiveHeaders))
  for(const {kind,base} of [
    {kind:'document',base:'/api/v1/secretariat/:mandateId/documents/:id/attachments'},
    {kind:'report',base:'/api/v1/pora/:mandateId/events/:id/report/attachments'},
  ] as const){
    const authorize=createMiddleware<GatewayEnv>(async(c,next)=>{
      for(const [k,v] of Object.entries(passiveHeaders))c.header(k,v)
      const url=new URL(c.req.url)
      const local=url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)
      const staged=c.env.ENABLE_PASSIVE_ARCHIVE_GATEWAY==='true'&&url.protocol==='https:'
      if(c.env.APP_MODE!=='development'||!(local||staged))return c.json(missing,404)
      if(c.req.method==='POST'&&!sameOrigin(c))return c.json({error:{code:'forbidden'}},403)
      const access=await session(c),token=sessionId(c)
      if(!access||!token)return c.json({error:{code:'unauthorized'}},401)
      const mandate=delegationId.safeParse(c.req.param('mandateId'))
      const id=archiveAttachmentId.safeParse(c.req.param('id'))
      const query=passiveArchiveQuery.safeParse(url.searchParams.size===1?Object.fromEntries(url.searchParams):null)
      if(!mandate.success||!id.success||!query.success)return c.json(invalid,400)
      c.set('target',{kind,id:id.data,version:query.data.version})
      c.set('gate',passiveArchiveGateway(scopePostgres(database(c.env),access.identity.subject,token,mandate.data),bucket(c.env)))
      await next()
    })
    routes.get(base,authorize,async c=>{
      const page=await c.var.gate.list(c.var.target)
      return page?c.json(page):c.json(missing,404)
    })
    routes.post(base,authorize,limit,async c=>{
      if(!c.req.header('Content-Type')?.toLowerCase().startsWith('multipart/form-data;'))return c.json(invalid,415)
      const data=await c.req.formData().catch(()=>null)
      const file=data?.get('file'),id=archiveAttachmentId.safeParse(data?.get('id'))
      if(!data||!file||typeof file==='string'||!id.success||[...data.keys()].sort().join(',')!=='file,id'
        ||!file.name.trim()||file.name.length>120||/[\p{Cc}\p{Cs}<>]/u.test(file.name)||file.type.length>100
        || /[\p{Cc}\p{Cs}]/u.test(file.type))return c.json(invalid,400)
      if(!file.size||file.size>PASSIVE_TEXT_MAX_BYTES)return c.json(invalid,413)
      const result=await c.var.gate.upload(c.var.target,{id:id.data,name:file.name,type:file.type,bytes:await file.arrayBuffer()})
      if(result.status==='sealed'||result.status==='replayed'||result.status==='blocked'){
        return c.json(passiveArchiveUploadResponse.parse({status:result.status,reason:'reason' in result?result.reason:null}),
          result.status==='sealed'?201:result.status==='replayed'?200:422)
      }
      return c.json({error:{code:result.status}},result.status==='not_found'?404:result.status==='conflict'?409:
        result.status==='limited'?429:503)
    })
    // Owner-only. Authorization is decided by the database function; non-owners see the same 404 as a missing entry.
    routes.post(base+'/:attachmentId/hold',authorize,bodyLimit({maxSize:256,onError:c=>c.json(invalid,413)}),async c=>{
      const id=archiveAttachmentId.safeParse(c.req.param('attachmentId'))
      if(!id.success)return c.json(invalid,400)
      if(!c.req.header('Content-Type')?.toLowerCase().startsWith('application/json'))return c.json(invalid,415)
      const body=passiveArchiveHoldRequest.safeParse(await c.req.json().catch(()=>null))
      if(!body.success)return c.json(invalid,400)
      return await c.var.gate.setHold(c.var.target,id.data,body.data.hold)
        ?c.json(passiveArchiveHoldResponse.parse({legalHold:body.data.hold})):c.json(missing,404)
    })
    routes.post(base+'/:attachmentId/reseal',authorize,async c=>{
      const id=archiveAttachmentId.safeParse(c.req.param('attachmentId'))
      if(!id.success)return c.json(invalid,400)
      const result=await c.var.gate.reseal(c.var.target,id.data)
      if(result.status==='resealed'||result.status==='not_needed')return c.json(passiveArchiveResealResponse.parse({status:result.status}))
      return c.json({error:{code:result.status}},result.status==='not_found'?404:result.status==='unrecoverable'?409:503)
    })
    for(const mode of ['preview','download'] as const){
      routes.get(base+'/:attachmentId/'+mode,authorize,async c=>{
        const id=archiveAttachmentId.safeParse(c.req.param('attachmentId'))
        if(!id.success)return c.json(invalid,400)
        const response=await c.var.gate.read(c.var.target,id.data,mode)
        if(response.status==='not_found')return c.json(missing,404)
        if(response.status==='unavailable')return c.json(unavailable,503)
        if(response.status==='preview')return c.html(response.html,200,{
          'Content-Security-Policy':"sandbox; default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
          'Content-Disposition':'inline',
          'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
        })
        const filename=encodeURIComponent(response.name)
        return c.body(response.bytes,200,{
          'Content-Type':'application/octet-stream','Content-Length':String(response.bytes.byteLength),
          'Content-Disposition':"attachment; filename=lampiran.txt; filename*=UTF-8''"+filename,
        })
      })
    }
  }
  return routes
}
