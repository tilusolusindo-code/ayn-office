import {budgetCreate,budgetDecision,budgetExport,budgetQuery,delegationId,financeId,financeScopeOptionsQuery} from '@ayn/contracts'
import {Hono} from 'hono'
import {bodyLimit} from 'hono/body-limit'
import {createMiddleware} from 'hono/factory'
import {accessIdentityAuth,requireD1,sameOrigin} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {AccessIdentity} from '../access/identity'
import type {WorkerBindings} from '../env'
import {financeRepository} from './repository'
import {csvText} from './cash-routes'

type Budget=Pick<ReturnType<typeof financeRepository>,'scopeOptions'|'budgets'|'createBudget'|'decideBudget'|'exportBudget'>
type Env=AccessEnv & {Variables:{finance:Budget}}
const base='/api/v1/finance/:mandateId'
const invalid={error:{code:'invalid_request'}}
const missing={error:{code:'not_found'}}

export function budgetRoutes(
  verify:AccessVerifier,
  repository:(env:WorkerBindings,identity:AccessIdentity,hash:string,mandate:string)=>Budget =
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
