import { teamAttachmentCreate, teamAttachmentDownloadQuery, teamAttachmentId, teamAttachmentMaxBytes, delegationId, delegationScopesQuery, teamChecklistCreate, teamChecklistChange, teamChecklistItemId, teamCommentCreate, teamCommentsQuery, teamTaskCreate, teamTaskId, teamTasksQuery, teamTaskTransition, teamTransferInput } from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { accessAuth, sameOrigin } from '../access/auth'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import { createAccessVerifier } from '../access/identity'
import { validAttachment } from './attachment-repository'
import { teamRepository } from './repository'

type TeamEnv = AccessEnv & { Variables: { team: ReturnType<typeof teamRepository> } }
const base = '/api/v1/team/:mandateId'

export function teamRoutes(verify: AccessVerifier = createAccessVerifier()) {
  const router = new Hono<TeamEnv>()
  const { session } = accessAuth(verify)

  const authorize = createMiddleware<TeamEnv>(async (context, next) => {
    if (context.req.method !== 'GET' && !sameOrigin(context)) {
      return context.json({ error: { code: 'forbidden' } }, 403)
    }
    const access = await session(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)
    const mandate = delegationId.safeParse(context.req.param('mandateId'))
    if (!mandate.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    context.set('team', teamRepository(access.db, access.identity, access.idHash, mandate.data,
      context.env.APP_MODE === 'development' ? context.env.TASK_ATTACHMENTS : undefined))
    await next()
  })

  const limit = bodyLimit({ maxSize: 10000, onError: (context) => context.json({ error: { code: 'invalid_request' } }, 413) })

  router.get(base + '/members', authorize, async (context) => {
    const query = delegationScopesQuery.safeParse(context.req.query())
    if (!query.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.team.members(query.data.after)
    return result ? context.json(result) : context.json({ error: { code: 'not_found' } }, 404)
  })

  router.get(base + '/tasks', authorize, async (context) => {
    const query = teamTasksQuery.safeParse(context.req.query())
    if (!query.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.team.tasks(query.data)
    return result ? context.json(result) : context.json({ error: { code: 'not_found' } }, 404)
  })

  router.post(base + '/tasks', authorize, limit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const input = teamTaskCreate.safeParse(await context.req.json().catch(() => null))
    if (!input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.team.create(input.data)
    if (result === 'created' || result === 'replayed') return context.json({ id: input.data.id }, result === 'created' ? 201 : 200)
    return context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })

  router.patch(base + '/tasks/:id', authorize, limit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const id = teamTaskId.safeParse(context.req.param('id'))
    const input = teamTaskTransition.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.team.transition(id.data, input.data)
    if (result === 'updated') return context.body(null, 204)
    return context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })

  router.post(base + '/tasks/:id/checklist', authorize, limit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const id = teamTaskId.safeParse(context.req.param('id'))
    const input = teamChecklistCreate.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.team.addChecklistItem(id.data, input.data)
    if (result === 'created') return context.json({ id: input.data.id }, 201)
    return context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })

  router.patch(base + '/tasks/:id/checklist/:itemId', authorize, limit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const id = teamTaskId.safeParse(context.req.param('id'))
    const item = teamChecklistItemId.safeParse(context.req.param('itemId'))
    const input = teamChecklistChange.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !item.success || !input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.team.changeChecklistItem(id.data, item.data, input.data)
    if (result === 'updated') return context.body(null, 204)
    return context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })

  router.get(base + '/tasks/:id/comments', authorize, async (context) => {
    const id = teamTaskId.safeParse(context.req.param('id'))
    const query = teamCommentsQuery.safeParse(context.req.query())
    if (!id.success || !query.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const page = await context.var.team.comments(id.data, query.data)
    return page ? context.json(page) : context.json({ error: { code: 'not_found' } }, 404)
  })

  router.post(base + '/tasks/:id/comments', authorize, limit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const id = teamTaskId.safeParse(context.req.param('id'))
    const input = teamCommentCreate.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.team.addComment(id.data, input.data)
    if (result === 'created' || result === 'replayed') return context.json({ id: input.data.id }, result === 'created' ? 201 : 200)
    return context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })

  router.get(base + '/tasks/:id/attachments', authorize, async (context) => {
    const id = teamTaskId.safeParse(context.req.param('id'))
    if (!id.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const page = await context.var.team.attachments(id.data)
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
    const result = await context.var.team.addAttachment(id.data, input.data, bytes)
    if (result === 'created' || result === 'replayed') return context.json({ id: input.data.id }, result === 'created' ? 201 : 200)
    return context.json({ error: { code: result } }, result === 'conflict' ? 409 : result === 'unavailable' ? 503 : 404)
  })

  router.get(base + '/tasks/:id/attachments/:attachmentId/download', authorize, async (context) => {
    const id = teamTaskId.safeParse(context.req.param('id'))
    const attachment = teamAttachmentId.safeParse(context.req.param('attachmentId'))
    const query = teamAttachmentDownloadQuery.safeParse(context.req.query())
    if (!id.success || !attachment.success || !query.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.team.downloadAttachment(id.data, attachment.data, query.data.generation)
    if (result.status !== 'ok') return context.json({ error: { code: result.status } },
      result.status === 'conflict' ? 409 : result.status === 'unavailable' ? 503 : 404)
    const name = encodeURIComponent(result.name).replace(/[!'()*]/g, (char) => '%' + char.charCodeAt(0).toString(16))
    return context.body(result.bytes, 200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': "attachment; filename=attachment; filename*=UTF-8''" + name,
      'Content-Length': String(result.bytes.byteLength),
    })
  })

  router.get(base + '/tasks/:id/transfer-options', authorize, async (context) => {
    const id = teamTaskId.safeParse(context.req.param('id'))
    const query = delegationScopesQuery.safeParse(context.req.query())
    if (!id.success || !query.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const page = await context.var.team.transferOptions(id.data, query.data.after)
    return page ? context.json(page) : context.json({ error: { code: 'not_found' } }, 404)
  })

  router.post(base + '/tasks/:id/transfer', authorize, limit, async (context) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return context.json({ error: { code: 'invalid_request' } }, 415)
    }
    const id = teamTaskId.safeParse(context.req.param('id'))
    const input = teamTransferInput.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !input.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const result = await context.var.team.transfer(id.data, input.data)
    if (result === 'updated') return context.body(null, 204)
    return context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })

  return router
}
