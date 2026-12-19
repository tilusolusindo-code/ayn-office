import {delegationId,teamAttachmentCreate,teamAttachmentDownloadQuery,teamAttachmentId,teamAttachmentMaxBytes,teamTaskId} from '@ayn/contracts'
import {Hono} from 'hono'
import {bodyLimit} from 'hono/body-limit'
import {createMiddleware} from 'hono/factory'
import {accessIdentityAuth,requireD1,sameOrigin} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {AccessIdentity} from '../access/identity'
import {attachmentStore} from '../attachment-store'
import type {WorkerBindings} from '../env'
import {validAttachment} from '../private-file'
import {attachmentRepository} from './attachment-repository'

type Repository = ReturnType<typeof attachmentRepository>
type AttachmentEnv = AccessEnv & {Variables:{attachments:Repository}}
const base = '/api/v1/team/:mandateId'

export function teamAttachmentRoutes(
  verify:AccessVerifier,
  repository:(env:WorkerBindings,identity:AccessIdentity,hash:string,mandate:string)=>Repository =
    (env,identity,hash,mandate)=>attachmentRepository(requireD1(env),[hash,identity.subject,identity.email,mandate],attachmentStore(env)),
) {
  const router = new Hono<AttachmentEnv>()
  const {session}=accessIdentityAuth(verify)
  const authorize=createMiddleware<AttachmentEnv>(async (context,next)=>{
    if (context.req.method!=='GET'&&!sameOrigin(context)) return context.json({error:{code:'forbidden'}},403)
    const access=await session(context)
    if (!access) return context.json({error:{code:'unauthorized'}},401)
    const mandate=delegationId.safeParse(context.req.param('mandateId'))
    if (!mandate.success) return context.json({error:{code:'invalid_request'}},400)
    context.set('attachments',repository(context.env,access.identity,access.idHash,mandate.data))
    await next()
  })

  router.get(base + '/tasks/:id/attachments', authorize, async (context) => {
    const id = teamTaskId.safeParse(context.req.param('id'))
    if (!id.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const page = await context.var.attachments.attachments(id.data)
    return page ? context.json(page) : context.json({ error: { code: 'not_found' } }, 404)
  })

  const uploadLimit = bodyLimit({ maxSize: teamAttachmentMaxBytes + 16384,
    onError: (context) => context.json({ error: { code: 'invalid_request' } }, 413) })
  router.post(base + '/tasks/:id/attachments', authorize, uploadLimit, async (context) => {
    if (!context.req.header('Content-Type')?.toLowerCase().startsWith('multipart/form-data;')) {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const id = teamTaskId.safeParse(context.req.param('id'))
    const data = await context.req.formData().catch(() => null)
    const file = data?.get('file')
    if (!id.success || !data || !file || typeof file === 'string' ||
      [...data.keys()].sort().join(',') !== 'assignmentGeneration,file,id') {
      return context.json({ error: { code: 'invalid_request' } }, 400)
    }
    if (file.size > teamAttachmentMaxBytes) return context.json({ error: { code: 'invalid_request' } }, 413)
    const generation = teamAttachmentDownloadQuery.safeParse({ generation: data.get('assignmentGeneration') })
    const input = teamAttachmentCreate.safeParse({ id: data.get('id'), assignmentGeneration: generation.data?.generation,
      name: file.name, contentType: file.type })
    if (!input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const bytes = await file.arrayBuffer()
    if (!validAttachment(input.data, bytes)) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.attachments.addAttachment(id.data, input.data, bytes)
    if (result === 'created' || result === 'replayed') return context.json({ id: input.data.id }, result === 'created' ? 201 : 200)
    return context.json({ error: { code: result } }, result === 'conflict' ? 409 : result === 'unavailable' ? 503 : 404)
  })

  router.get(base + '/tasks/:id/attachments/:attachmentId/download', authorize, async (context) => {
    const id = teamTaskId.safeParse(context.req.param('id'))
    const attachment = teamAttachmentId.safeParse(context.req.param('attachmentId'))
    const query = teamAttachmentDownloadQuery.safeParse(context.req.query())
    if (!id.success || !attachment.success || !query.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.attachments.downloadAttachment(id.data, attachment.data, query.data.generation)
    if (result.status !== 'ok') return context.json({ error: { code: result.status } },
      result.status === 'conflict' ? 409 : result.status === 'unavailable' ? 503 : 404)
    const name = encodeURIComponent(result.name).replace(/[!'()*]/g, (char) => '%' + char.charCodeAt(0).toString(16))
    return context.body(result.bytes, 200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': "attachment; filename=attachment; filename*=UTF-8''" + name,
      'Content-Length': String(result.bytes.byteLength),
    })
  })

  return router
}
