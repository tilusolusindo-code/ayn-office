import { attachmentStore } from '../attachment-store'
import { budgetCreate, budgetDecision, budgetExport, budgetQuery, cashExport, delegationId, financeDecision, financeId, financeProof, financeProofMaxBytes, financeQuery, financeScopeOptionsQuery, ledgerEntryCreate, ledgerQuery, reimbursementCreate } from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { accessAuth, sameOrigin } from '../access/auth'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import { createAccessVerifier } from '../access/identity'
import { validAttachment } from '../private-file'
import { financeProofRepository } from './proof-repository'
import { reimbursementRepository } from './reimbursement-repository'
import { financeRepository } from './repository'

type Env = AccessEnv & { Variables: { finance: ReturnType<typeof financeRepository>; proof: ReturnType<typeof financeProofRepository>; claims: ReturnType<typeof reimbursementRepository> } }
const base = '/api/v1/finance/:mandateId'
const invalid = { error: { code: 'invalid_request' } }
const missing = { error: { code: 'not_found' } }

function csvText(value: string) {
  const safe = /^[\s\p{Cc}\p{Cf}]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(value) ? "'" + value : value
  return '"' + safe.replaceAll('"','""') + '"'
}

export function financeRoutes(verify: AccessVerifier = createAccessVerifier()) {
  const router = new Hono<Env>()
  const { session } = accessAuth(verify)
  const authorize = createMiddleware<Env>(async (context, next) => {
    if (context.req.method !== 'GET' && !sameOrigin(context)) return context.json({ error: { code: 'forbidden' } }, 403)
    const access = await session(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)
    const mandate = delegationId.safeParse(context.req.param('mandateId'))
    if (!mandate.success) return context.json(invalid, 400)
    context.set('finance', financeRepository(access.db, access.identity, access.idHash, mandate.data))
    context.set('proof',financeProofRepository(access.db,[access.idHash,access.identity.subject,access.identity.email,mandate.data],
      attachmentStore(context.env)))

    context.set('claims',reimbursementRepository(access.db,[access.idHash,access.identity.subject,access.identity.email,mandate.data]))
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

  router.get(base + '/events', authorize, async (context) => {
    const input = financeQuery.pick({ after: true }).safeParse(context.req.query())
    if (!input.success) return context.json(invalid, 400)
    const page = await context.var.finance.events(input.data.after)
    return page ? context.json(page) : context.json(missing, 404)
  })
  router.get(base + '/entries', authorize, async (context) => {
    const input = ledgerQuery.safeParse(context.req.query())
    if (!input.success) return context.json(invalid, 400)
    const page = await context.var.finance.list(input.data.eventId,input.data.after,input.data.book)
    return page ? context.json(page) : context.json(missing, 404)
  })
  router.post(base + '/entries/export', authorize, limit, jsonOnly, async (context) => {
    const input = cashExport.safeParse(await context.req.json().catch(() => null))
    if (!input.success) return context.json(invalid,400)
    const result = await context.var.finance.exportCash(input.data)
    if (result.status === 'not_found') return context.json(missing,404)
    if (result.status === 'too_many') return context.json({error:{code:'export_limit'}},422)
    const lines = result.rows.map((row)=>[
      row.id,row.occurredOn,row.direction,row.amountIdr,csvText(row.memo),row.status,csvText(row.note),
    ].join(','))
    return context.body('id,tanggal,arah,nominal_idr,keterangan,status,referensi\r\n' + lines.map((line)=>line+'\r\n').join(''),200,{
      'Content-Type':'text/csv; charset=utf-8',
      'Content-Disposition':'attachment; filename="buku-kas.csv"',
      'Cache-Control':'private, no-store',
    })
  })
  router.post(base + '/entries', authorize, limit, jsonOnly, async (context) => {
    const input = ledgerEntryCreate.safeParse(await context.req.json().catch(() => null))
    if (!input.success) return context.json(invalid, 400)
    const result = await context.var.finance.create(input.data)
    return result === 'created' || result === 'replayed' ? context.json({ id: input.data.id }, result === 'created' ? 201 : 200)
      : context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })
  router.patch(base + '/entries/:id', authorize, limit, jsonOnly, async (context) => {
    const id = financeId.safeParse(context.req.param('id'))
    const input = financeDecision.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !input.success) return context.json(invalid, 400)
    const result = await context.var.finance.decide(id.data,input.data)
    return result === 'updated' ? context.body(null,204) : context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })
  router.get(base + '/budget-scopes',authorize,async (context)=>{
    const input = financeScopeOptionsQuery.safeParse(context.req.query())
    if (!input.success) return context.json(invalid,400)
    const page = await context.var.finance.scopeOptions(input.data.eventId,input.data.after)
    return page?context.json(page):context.json(missing,404)
  })
  router.get(base + '/budgets', authorize, async (context) => {
    const input = budgetQuery.safeParse(context.req.query())
    if (!input.success) return context.json(invalid,400)
    const {after,...scope} = input.data
    const page = await context.var.finance.budgets(scope,after)
    return page?context.json(page):context.json(missing,404)
  })
  router.post(base + '/budgets/export',authorize,limit,jsonOnly,async (context)=>{
    const input = budgetExport.safeParse(await context.req.json().catch(()=>null))
    if (!input.success) return context.json(invalid,400)
    const result = await context.var.finance.exportBudget(input.data)
    if (result.status==='not_found') return context.json(missing,404)
    if (result.status==='too_many') return context.json({error:{code:'export_limit'}},422)
    const lines = result.rows.map((row)=>[row.id,csvText(row.label),row.quantity,row.unitPriceIdr,row.totalIdr,row.status,csvText(row.note)].join(','))
    return context.body('id,uraian,kuantitas,harga_satuan_idr,jumlah_idr,status,catatan\r\n'+lines.map((line)=>line+'\r\n').join(''),200,{
      'Content-Type':'text/csv; charset=utf-8',
      'Content-Disposition':'attachment; filename="rab.csv"',
      'Cache-Control':'private, no-store',
    })
  })
  router.post(base + '/budgets', authorize, limit, jsonOnly, async (context) => {
    const input = budgetCreate.safeParse(await context.req.json().catch(() => null))
    if (!input.success) return context.json(invalid,400)
    const result = await context.var.finance.createBudget(input.data)
    return result === 'created' || result === 'replayed' ? context.json({id:input.data.id},result === 'created' ? 201 : 200)
      : context.json({error:{code:result}},result === 'conflict' ? 409 : 404)
  })
  router.patch(base + '/budgets/:id', authorize, limit, jsonOnly, async (context) => {
    const id = financeId.safeParse(context.req.param('id'))
    const input = budgetDecision.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !input.success) return context.json(invalid,400)
    const result = await context.var.finance.decideBudget(id.data,input.data)
    return result === 'updated' ? context.body(null,204) : context.json({error:{code:result}},result === 'conflict' ? 409 : 404)
  })
  return router
}
