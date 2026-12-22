import { delegationId, documentCreate, documentDetailQuery, documentFinalize, documentHistoryQuery, documentListQuery, documentUpdate, letterId } from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { accessIdentityAuth, requireD1, sameOrigin } from '../access/auth'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import { createAccessVerifier } from '../access/identity'
import type { AccessIdentity } from '../access/identity'
import type { WorkerBindings } from '../env'
import { documentRepository } from './document-repository'
import { secretariatLetterRoutes } from './letter-routes'

type Env = AccessEnv & { Variables: { documents: ReturnType<typeof documentRepository> } }
const base = '/api/v1/secretariat/:mandateId'
const invalid = {error:{code:'invalid_request'}}
const missing = {error:{code:'not_found'}}

export function secretariatRoutes(verify:AccessVerifier = createAccessVerifier()) {
  const router = new Hono<Env>()
  router.route('/',secretariatLetterRoutes(verify))
  router.route('/',secretariatDocumentRoutes(verify))
  return router
}

export function secretariatDocumentRoutes(
  verify:AccessVerifier = createAccessVerifier(),
  repository:(env:WorkerBindings,identity:AccessIdentity,hash:string,mandate:string)=>ReturnType<typeof documentRepository> =
    (env,identity,hash,mandate)=>documentRepository(requireD1(env),identity,hash,mandate),
) {
  const router = new Hono<Env>()
  const {session} = accessIdentityAuth(verify)
  const authorize = createMiddleware<Env>(async (context,next) => {
    if (context.req.method !== 'GET' && !sameOrigin(context)) return context.json({error:{code:'forbidden'}},403)
    const access = await session(context)
    if (!access) return context.json({error:{code:'unauthorized'}},401)
    const mandate = delegationId.safeParse(context.req.param('mandateId'))
    if (!mandate.success) return context.json(invalid,400)
    context.set('documents',repository(context.env,access.identity,access.idHash,mandate.data))
    await next()
  })
  const limit = bodyLimit({maxSize:12000,onError:(context)=>context.json(invalid,413)})
  const documentLimit = bodyLimit({maxSize:34000,onError:(context)=>context.json(invalid,413)})
  const jsonOnly = createMiddleware<Env>(async (context,next) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return context.json(invalid,415)
    await next()
  })
  const documents = base + '/documents'
  router.get(documents,authorize,async (context)=>{
    const input = documentListQuery.safeParse(context.req.query())
    if (!input.success) return context.json(invalid,400)
    const result = await context.var.documents.list(input.data.kind,input.data.after)
    return result ? context.json(result) : context.json(missing,404)
  })
  router.post(documents,authorize,documentLimit,jsonOnly,async (context)=>{
    const input = documentCreate.safeParse(await context.req.json().catch(()=>null))
    if (!input.success) return context.json(invalid,400)
    const result = await context.var.documents.create(input.data)
    return result==='created'||result==='replayed'?context.json({id:input.data.id},result==='created'?201:200)
      :context.json({error:{code:result}},result==='conflict'?409:404)
  })
  router.get(documents + '/:id',authorize,async (context)=>{
    const id = letterId.safeParse(context.req.param('id'))
    const input = documentDetailQuery.safeParse(context.req.query())
    if (!id.success || !input.success) return context.json(invalid,400)
    const result = await context.var.documents.detail(id.data,input.data.version)
    return result ? context.json(result) : context.json(missing,404)
  })
  router.get(documents + '/:id/history',authorize,async (context)=>{
    const id = letterId.safeParse(context.req.param('id'))
    const input = documentHistoryQuery.safeParse(context.req.query())
    if (!id.success || !input.success) return context.json(invalid,400)
    const result = await context.var.documents.history(id.data,input.data.before)
    return result ? context.json(result) : context.json(missing,404)
  })
  router.patch(documents + '/:id',authorize,documentLimit,jsonOnly,async (context)=>{
    const id = letterId.safeParse(context.req.param('id'))
    const input = documentUpdate.safeParse(await context.req.json().catch(()=>null))
    if (!id.success || !input.success) return context.json(invalid,400)
    const result = await context.var.documents.change(id.data,input.data.version,input.data)
    return result==='updated'?context.body(null,204):context.json({error:{code:result}},result==='conflict'?409:404)
  })
  router.post(documents + '/:id/finalize',authorize,limit,jsonOnly,async (context)=>{
    const id = letterId.safeParse(context.req.param('id'))
    const input = documentFinalize.safeParse(await context.req.json().catch(()=>null))
    if (!id.success || !input.success) return context.json(invalid,400)
    const result = await context.var.documents.change(id.data,input.data.version)
    return result==='updated'?context.body(null,204):context.json({error:{code:result}},result==='conflict'?409:404)
  })
  router.post(documents + '/:id/pdf',authorize,limit,jsonOnly,async (context)=>{
    const id = letterId.safeParse(context.req.param('id'))
    const input = documentFinalize.safeParse(await context.req.json().catch(()=>null))
    if (!id.success || !input.success) return context.json(invalid,400)
    const document = await context.var.documents.detail(id.data,input.data.version)
    if (!document) return context.json(missing,404)
    if (document.kind!=='document' || document.status!=='final') return context.json({error:{code:'conflict'}},409)
    const {documentPdf} = await import('../pdf')
    const pdf = await documentPdf(document)
    if (!pdf) return context.json({error:{code:'unsupported_characters'}},422)
    if (!await context.var.documents.auditExport(id.data,input.data.version)) return context.json(missing,404)
    return context.body(new Uint8Array(pdf),200,{
      'Content-Type':'application/pdf',
      'Content-Disposition':'attachment; filename="dokumen-v'+document.version+'.pdf"',
      'Cache-Control':'no-store',
    })
  })
  return router
}
