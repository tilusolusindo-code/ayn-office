import {cashExport,delegationId,financeDecision,financeId,financeQuery,ledgerEntryCreate,ledgerQuery} from '@ayn/contracts'
import {Hono} from 'hono'
import {bodyLimit} from 'hono/body-limit'
import {createMiddleware} from 'hono/factory'
import {accessIdentityAuth,requireD1,sameOrigin} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {AccessIdentity} from '../access/identity'
import type {WorkerBindings} from '../env'
import {financeRepository} from './repository'

type Cash=Pick<ReturnType<typeof financeRepository>,'events'|'list'|'create'|'decide'|'exportCash'>
type Env=AccessEnv & {Variables:{finance:Cash}}
const base='/api/v1/finance/:mandateId'
const invalid={error:{code:'invalid_request'}}
const missing={error:{code:'not_found'}}

export function csvText(value: string) {
  const safe = /^[\s\p{Cc}\p{Cf}]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(value) ? "'" + value : value
  return '"' + safe.replaceAll('"','""') + '"'
}

export function cashRoutes(
  verify:AccessVerifier,
  repository:(env:WorkerBindings,identity:AccessIdentity,hash:string,mandate:string)=>Cash =
    (env,identity,hash,mandate)=>financeRepository(requireD1(env),identity,hash,mandate),
) {
  const router=new Hono<Env>()
  const {session}=accessIdentityAuth(verify)
  const authorize=createMiddleware<Env>(async(context,next)=>{
    if (context.req.method!=='GET'&&!sameOrigin(context)) return context.json({error:{code:'forbidden'}},403)
    const access=await session(context)
    if (!access) return context.json({error:{code:'unauthorized'}},401)
    const mandate=delegationId.safeParse(context.req.param('mandateId'))
    if (!mandate.success) return context.json(invalid,400)
    context.set('finance',repository(context.env,access.identity,access.idHash,mandate.data))
    await next()
  })
  const limit=bodyLimit({maxSize:8000,onError:context=>context.json(invalid,413)})
  const jsonOnly=createMiddleware<Env>(async(context,next)=>{
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()!=='application/json') return context.json(invalid,415)
    await next()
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
  return router
}
