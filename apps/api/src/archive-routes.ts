import { attachmentStore } from './attachment-store'
import { archiveAttachment, archiveAttachmentId, archiveAttachmentMaxBytes, archiveAttachmentQuery, delegationId } from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { accessIdentityAuth, requireD1, sameOrigin } from './access/auth'
import type { AccessEnv, AccessVerifier } from './access/auth'
import { createAccessVerifier } from './access/identity'
import type { AccessIdentity } from './access/identity'
import type { WorkerBindings } from './env'
import { archiveAttachmentRepository } from './archive-repository'
import { validAttachment } from './private-file'

type ArchiveEnv = AccessEnv & {Variables:{archive:ReturnType<typeof archiveAttachmentRepository>}}
const invalid = {error:{code:'invalid_request'}}
const missing = {error:{code:'not_found'}}

export function archiveRoutes(
  verify:AccessVerifier=createAccessVerifier(),
  repository:(env:WorkerBindings,identity:AccessIdentity,hash:string,mandate:string,kind:'document'|'report')=>ReturnType<typeof archiveAttachmentRepository> =
    (env,identity,hash,mandate,kind)=>archiveAttachmentRepository(requireD1(env),[hash,identity.subject,identity.email,mandate],kind,attachmentStore(env)),
) {
  const router = new Hono<ArchiveEnv>()
  const {session} = accessIdentityAuth(verify)
  const limit = bodyLimit({maxSize:archiveAttachmentMaxBytes+16384,onError:(context)=>context.json(invalid,413)})
  const endpoints = [
    {kind:'document',base:'/api/v1/secretariat/:mandateId/documents/:id/attachments'},
    {kind:'report',base:'/api/v1/pora/:mandateId/events/:id/report/attachments'},
  ] as const

  for (const {kind,base} of endpoints) {
    const authorize = createMiddleware<ArchiveEnv>(async (context,next)=>{
      if (context.req.method!=='GET' && !sameOrigin(context)) return context.json({error:{code:'forbidden'}},403)
      const access = await session(context)
      if (!access) return context.json({error:{code:'unauthorized'}},401)
      const mandate = delegationId.safeParse(context.req.param('mandateId'))
      if (!mandate.success) return context.json(invalid,400)
      context.set('archive',repository(context.env,access.identity,access.idHash,mandate.data,kind))
      await next()
    })

    router.get(base,authorize,async (context)=>{
      const id = archiveAttachmentId.safeParse(context.req.param('id'))
      const query = archiveAttachmentQuery.safeParse(context.req.query())
      if (!id.success || !query.success) return context.json(invalid,400)
      const result = await context.var.archive.list(id.data,query.data.version)
      return result?context.json(result):context.json(missing,404)
    })

    router.post(base,authorize,limit,async (context)=>{
      if (!context.req.header('Content-Type')?.toLowerCase().startsWith('multipart/form-data;')) return context.json(invalid,415)
      const id = archiveAttachmentId.safeParse(context.req.param('id'))
      const query = archiveAttachmentQuery.safeParse(context.req.query())
      const data = await context.req.formData().catch(()=>null)
      const file = data?.get('file')
      if (!id.success || !query.success || !data || !file || typeof file==='string' || [...data.keys()].sort().join(',')!=='file,id') {
        return context.json(invalid,400)
      }
      if (file.size>archiveAttachmentMaxBytes) return context.json(invalid,413)
      const input = archiveAttachment.safeParse({id:data.get('id'),name:file.name,contentType:file.type})
      if (!input.success) return context.json(invalid,400)
      const bytes = await file.arrayBuffer()
      if (!validAttachment(input.data,bytes)) return context.json(invalid,400)
      const result = await context.var.archive.upload(id.data,query.data.version,input.data,bytes)
      if (result==='created'||result==='replayed') return context.body(null,result==='created'?201:204)
      return context.json({error:{code:result}},result==='conflict'?409:result==='unavailable'?503:404)
    })

    router.get(base+'/:attachmentId/download',authorize,async (context)=>{
      const id = archiveAttachmentId.safeParse(context.req.param('id'))
      const attachmentId = archiveAttachmentId.safeParse(context.req.param('attachmentId'))
      const query = archiveAttachmentQuery.safeParse(context.req.query())
      if (!id.success || !attachmentId.success || !query.success) return context.json(invalid,400)
      const result = await context.var.archive.download(id.data,query.data.version,attachmentId.data)
      if (result.status!=='ok') return context.json({error:{code:result.status}},result.status==='unavailable'?503:404)
      const name = encodeURIComponent(result.name).replace(/[!'()*]/g,(character)=>'%'+character.charCodeAt(0).toString(16))
      return context.body(result.bytes,200,{
        'Content-Type':'application/octet-stream',
        'Content-Disposition':"attachment; filename=lampiran; filename*=UTF-8''"+name,
        'Content-Length':String(result.bytes.byteLength),
        'Cache-Control':'no-store',
      })
    })
  }
  return router
}
