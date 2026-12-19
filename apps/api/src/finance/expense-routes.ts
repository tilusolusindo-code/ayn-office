import { attachmentStore } from '../attachment-store'
import { delegationId, financeId, financeProof, financeProofMaxBytes, financeQuery, reimbursementCreate } from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { accessIdentityAuth, requireD1, sameOrigin } from '../access/auth'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import type { AccessIdentity } from '../access/identity'
import type { WorkerBindings } from '../env'
import { createAccessVerifier } from '../access/identity'
import { validAttachment } from '../private-file'
import { financeProofRepository } from './proof-repository'
import { reimbursementRepository } from './reimbursement-repository'
type Reimbursements = { proof: ReturnType<typeof financeProofRepository>; claims: ReturnType<typeof reimbursementRepository> }
type Env = AccessEnv & { Variables: Reimbursements }
const base = '/api/v1/finance/:mandateId'
const invalid = { error: { code: 'invalid_request' } }
const missing = { error: { code: 'not_found' } }

export function expenseRoutes(
  verify: AccessVerifier = createAccessVerifier(),
  repository: (env:WorkerBindings,identity:AccessIdentity,hash:string,mandate:string)=>Reimbursements =
    (env,identity,hash,mandate)=>{
      const db = requireD1(env)
      const actor = [hash,identity.subject,identity.email,mandate] as const
      return {
        proof:financeProofRepository(db,actor,attachmentStore(env)),
        claims:reimbursementRepository(db,actor),
      }
    },
) {
  const router = new Hono<Env>()
  const { session } = accessIdentityAuth(verify)
  const authorize = createMiddleware<Env>(async (context, next) => {
    if (context.req.method !== 'GET' && !sameOrigin(context)) return context.json({ error: { code: 'forbidden' } }, 403)
    const access = await session(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)
    const mandate = delegationId.safeParse(context.req.param('mandateId'))
    if (!mandate.success) return context.json(invalid, 400)
    const {proof,claims} = repository(context.env,access.identity,access.idHash,mandate.data)
    context.set('proof',proof)
    context.set('claims',claims)
    await next()
  })
  const limit = bodyLimit({ maxSize: 8000, onError: (context) => context.json(invalid, 413) })
  const jsonOnly = createMiddleware<Env>(async (context, next) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return context.json(invalid, 415)
    await next()
  })

  const claims = base + '/reimbursements'
  router.get(claims,authorize,async (context)=>{
    const input = financeQuery.pick({after:true}).safeParse(context.req.query())
    if (!input.success) return context.json(invalid,400)
    const result = await context.var.claims.list(input.data.after)
    return result?context.json(result):context.json(missing,404)
  })
  router.get(claims+'/events',authorize,async (context)=>{
    const input = financeQuery.pick({after:true}).safeParse(context.req.query())
    if (!input.success) return context.json(invalid,400)
    const result = await context.var.claims.events(input.data.after)
    return result?context.json(result):context.json(missing,404)
  })
  router.post(claims,authorize,limit,jsonOnly,async (context)=>{
    const input = reimbursementCreate.safeParse(await context.req.json().catch(()=>null))
    if (!input.success) return context.json(invalid,400)
    const result = await context.var.claims.submit(input.data)
    if (result==='created'||result==='replayed') return context.json({id:input.data.id},result==='created'?201:200)
    return context.json({error:{code:result}},result==='conflict'?409:404)
  })

  const proof = base + '/entries/:id/proof'
  router.get(proof,authorize,async (context)=>{
    const id = financeId.safeParse(context.req.param('id'))
    if (!id.success) return context.json(invalid,400)
    const result = await context.var.proof.info(id.data)
    return result?context.json(result):context.json(missing,404)
  })
  router.post(proof,authorize,bodyLimit({maxSize:financeProofMaxBytes+16384,onError:(context)=>context.json(invalid,413)}),async (context)=>{
    if (!context.req.header('Content-Type')?.toLowerCase().startsWith('multipart/form-data;')) return context.json(invalid,415)
    const id = financeId.safeParse(context.req.param('id'))
    const data = await context.req.formData().catch(()=>null)
    const file = data?.get('file')
    if (!id.success || !data || !file || typeof file==='string' || [...data.keys()].join(',')!=='file') return context.json(invalid,400)
    if (file.size>financeProofMaxBytes) return context.json(invalid,413)
    const input = financeProof.safeParse({name:file.name,contentType:file.type})
    if (!input.success) return context.json(invalid,400)
    const bytes = await file.arrayBuffer()
    if (!validAttachment(input.data,bytes)) return context.json(invalid,400)
    const result = await context.var.proof.upload(id.data,input.data,bytes)
    if (result==='created'||result==='replayed') return context.body(null,result==='created'?201:204)
    return context.json({error:{code:result}},result==='conflict'?409:result==='unavailable'?503:404)
  })
  router.get(proof + '/download',authorize,async (context)=>{
    const id = financeId.safeParse(context.req.param('id'))
    if (!id.success) return context.json(invalid,400)
    const result = await context.var.proof.download(id.data)
    if (result.status!=='ok') return context.json({error:{code:result.status}},result.status==='unavailable'?503:404)
    const name = encodeURIComponent(result.name).replace(/[!'()*]/g,(character)=>'%'+character.charCodeAt(0).toString(16))
    return context.body(result.bytes,200,{
      'Content-Type':'application/octet-stream',
      'Content-Disposition':"attachment; filename=bukti; filename*=UTF-8''"+name,
      'Content-Length':String(result.bytes.byteLength),
      'Cache-Control':'no-store',
    })
  })

  return router
}
