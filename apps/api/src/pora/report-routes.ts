import {delegationId,poraId,poraReportApproval,poraReportDraft} from '@ayn/contracts'
import {Hono} from 'hono'
import {bodyLimit} from 'hono/body-limit'
import {createMiddleware} from 'hono/factory'
import {accessIdentityAuth,requireD1,sameOrigin} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import {createAccessVerifier} from '../access/identity'
import type {AccessIdentity} from '../access/identity'
import type {WorkerBindings} from '../env'
import {poraReportRepository} from './report-repository'

type ReportEnv=AccessEnv & {Variables:{report:ReturnType<typeof poraReportRepository>}}
const base='/api/v1/pora/:mandateId'
const invalid={error:{code:'invalid_request'}}
const missing={error:{code:'not_found'}}

export function poraReportRoutes(
  verify:AccessVerifier=createAccessVerifier(),
  repository:(env:WorkerBindings,identity:AccessIdentity,hash:string,mandate:string)=>ReturnType<typeof poraReportRepository> =
    (env,identity,hash,mandate)=>poraReportRepository(requireD1(env),identity,hash,mandate),
) {
  const router=new Hono<ReportEnv>()
  const {session}=accessIdentityAuth(verify)
  const authorize=createMiddleware<ReportEnv>(async(context,next)=>{
    if (context.req.method!=='GET'&&!sameOrigin(context)) return context.json({error:{code:'forbidden'}},403)
    const access=await session(context)
    if (!access) return context.json({error:{code:'unauthorized'}},401)
    const mandate=delegationId.safeParse(context.req.param('mandateId'))
    if (!mandate.success) return context.json(invalid,400)
    context.set('report',repository(context.env,access.identity,access.idHash,mandate.data))
    await next()
  })
  const jsonLimit=bodyLimit({maxSize:12000,onError:context=>context.json(invalid,413)})
  const jsonOnly=createMiddleware<ReportEnv>(async(context,next)=>{
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()!=='application/json')
      return context.json(invalid,415)
    await next()
  })

  const report = base + '/events/:id/report'
  router.get(report, authorize, async (context) => {
    const event = poraId.safeParse(context.req.param('id'))
    if (!event.success) return context.json(invalid, 400)
    const result = await context.var.report.get(event.data)
    return result ? context.json(result) : context.json(missing, 404)
  })
  router.put(report, authorize, jsonLimit, jsonOnly, async (context) => {
    const event = poraId.safeParse(context.req.param('id'))
    const input = poraReportDraft.safeParse(await context.req.json().catch(() => null))
    if (!event.success || !input.success) return context.json(invalid, 400)
    const result = await context.var.report.save(event.data, input.data)
    return result === 'saved' ? context.body(null, 204) : context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })
  router.post(report + '/approve', authorize, jsonLimit, jsonOnly, async (context) => {
    const event = poraId.safeParse(context.req.param('id'))
    const input = poraReportApproval.safeParse(await context.req.json().catch(() => null))
    if (!event.success || !input.success) return context.json(invalid, 400)
    const result = await context.var.report.approve(event.data,input.data.version)
    return result === 'saved' ? context.body(null, 204) : context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })

  router.post(report + '/pdf', authorize, jsonLimit, jsonOnly, async (context) => {
    const event = poraId.safeParse(context.req.param('id'))
    const input = poraReportApproval.safeParse(await context.req.json().catch(() => null))
    if (!event.success || !input.success) return context.json(invalid, 400)
    const entry = await context.var.report.get(event.data)
    if (!entry) return context.json(missing, 404)
    const current = entry.report
    if (current?.status !== 'final' || current.version !== input.data.version) return context.json({error:{code:'conflict'}},409)

    const lines = ['Hasil kegiatan',current.results,'','Evaluasi',current.evaluation]
    if (current.followUp) lines.push('','Tindak lanjut',current.followUp)
    const finance = entry.finance
    if (finance) {
      const decimal = new Intl.NumberFormat('id-ID',{maximumFractionDigits:0})
      const rupiah = (amount:string|bigint) => 'Rp '+decimal.format(BigInt(amount))
      lines.push('','Realisasi keuangan saat pengesahan',
        'Tanggal pencatatan (UTC) '+finance.capturedAt.slice(0,10),
        'Anggaran disetujui '+rupiah(finance.approvedBudget),
        'Pemasukan tercatat '+rupiah(finance.acceptedIncome),
        'Pengeluaran tercatat '+rupiah(finance.acceptedExpense),
        'Pengeluaran direkonsiliasi '+rupiah(finance.reconciledExpense),
        'Sisa anggaran '+rupiah(BigInt(finance.approvedBudget)-BigInt(finance.acceptedExpense)))
    }
    const {documentPdf} = await import('../pdf')
    const pdf = await documentPdf({
      title:'LPJ · '+entry.eventName,version:current.version,content:lines.join('\n'),
      confidentiality:finance?'confidential':'office',
    })
    if (!pdf) return context.json({error:{code:'unsupported_characters'}},422)
    if (!await context.var.report.auditExport(event.data,current.version,Boolean(finance))) return context.json(missing,404)
    return context.body(new Uint8Array(pdf),200,{
      'Content-Type':'application/pdf',
      'Content-Disposition':'attachment; filename="lpj-v'+current.version+'.pdf"',
      'Cache-Control':'no-store',
    })
  })

  return router
}
