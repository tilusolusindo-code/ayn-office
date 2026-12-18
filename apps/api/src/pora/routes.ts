import { committeeDivisionCreate, committeeDivisionUpdate, committeeDivisionsQuery, committeeInvitationCreate, committeeMembersQuery, delegationId, poraEventCreate, poraEventsQuery, poraEventUpdate, poraId, poraProgramCreate, poraProgramsQuery, poraProgramUpdate, poraReportApproval, poraReportDraft } from '@ayn/contracts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { accessAuth, sameOrigin } from '../access/auth'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import { createAccessVerifier } from '../access/identity'
import { poraReportRepository } from './report-repository'
import { poraRepository } from './repository'
import { committeeRepository } from './committee-repository'
import { delegationRepository } from '../access/delegation-repository'

type PoraEnv = AccessEnv & { Variables: {
  report: ReturnType<typeof poraReportRepository>
  pora: ReturnType<typeof poraRepository>
  committee: ReturnType<typeof committeeRepository>
  delegation: ReturnType<typeof delegationRepository>
} }
const base = '/api/v1/pora/:mandateId'
const divisions = base + '/events/:id/committee/divisions'
const invalid = { error: { code: 'invalid_request' } }
const missing = { error: { code: 'not_found' } }

export function poraRoutes(verify: AccessVerifier = createAccessVerifier()) {
  const router = new Hono<PoraEnv>()
  const { session } = accessAuth(verify)
  const authorize = createMiddleware<PoraEnv>(async (context, next) => {
    if (context.req.method !== 'GET' && !sameOrigin(context)) return context.json({ error: { code: 'forbidden' } }, 403)
    const access = await session(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)
    const mandate = delegationId.safeParse(context.req.param('mandateId'))
    if (!mandate.success) return context.json(invalid, 400)
    context.set('report', poraReportRepository(access.db, access.identity, access.idHash, mandate.data))
    context.set('pora', poraRepository(access.db, access.identity, access.idHash, mandate.data))
    context.set('committee', committeeRepository(access.db, access.identity, access.idHash, mandate.data))
    context.set('delegation', delegationRepository(access.db, access.identity, access.idHash, mandate.data))
    await next()
  })
  const jsonLimit = bodyLimit({ maxSize: 12000, onError: (context) => context.json(invalid, 413) })
  const jsonOnly = createMiddleware<PoraEnv>(async (context, next) => {
    if (context.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return context.json(invalid, 415)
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

  router.get(base + '/programs', authorize, async (context) => {
    const input = poraProgramsQuery.safeParse(context.req.query())
    if (!input.success) return context.json(invalid, 400)
    const page = await context.var.pora.programs(input.data.after)
    return page ? context.json(page) : context.json(missing, 404)
  })
  router.get(base + '/events', authorize, async (context) => {
    const input = poraEventsQuery.safeParse(context.req.query())
    if (!input.success) return context.json(invalid, 400)
    const page = await context.var.pora.events(input.data)
    return page ? context.json(page) : context.json(missing, 404)
  })
  router.get(divisions, authorize, async (context) => {
    const event = poraId.safeParse(context.req.param('id'))
    const input = committeeDivisionsQuery.safeParse(context.req.query())
    if (!event.success || !input.success) return context.json(invalid, 400)
    const page = await context.var.committee.divisions(event.data, input.data.after)
    return page ? context.json(page) : context.json(missing, 404)
  })
  router.post(divisions, authorize, jsonLimit, jsonOnly, async (context) => {
    const event = poraId.safeParse(context.req.param('id'))
    const input = committeeDivisionCreate.safeParse(await context.req.json().catch(() => null))
    if (!event.success || !input.success) return context.json(invalid, 400)
    const result = await context.var.committee.createDivision(event.data, input.data)
    return result === 'created' || result === 'replayed' ? context.json({ id: input.data.id }, result === 'created' ? 201 : 200)
      : context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })
  router.patch(divisions + '/:divisionId', authorize, jsonLimit, jsonOnly, async (context) => {
    const event = poraId.safeParse(context.req.param('id'))
    const division = delegationId.safeParse(context.req.param('divisionId'))
    const input = committeeDivisionUpdate.safeParse(await context.req.json().catch(() => null))
    if (!event.success || !division.success || !input.success) return context.json(invalid, 400)
    const result = await context.var.committee.updateDivision(event.data, division.data, input.data)
    return result === 'updated' ? context.body(null, 204) : context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })
  router.get(base + '/events/:id/committee/members', authorize, async (context) => {
    const event = poraId.safeParse(context.req.param('id'))
    const input = committeeMembersQuery.safeParse(context.req.query())
    if (!event.success || !input.success) return context.json(invalid, 400)
    const page = await context.var.committee.members(event.data, input.data)
    return page ? context.json(page) : context.json(missing, 404)
  })
  router.get(base + '/events/:id/committee/history', authorize, async (context) => {
    const event = poraId.safeParse(context.req.param('id'))
    const input = committeeDivisionsQuery.safeParse(context.req.query())
    if (!event.success || !input.success) return context.json(invalid, 400)
    const page = await context.var.committee.history(event.data, input.data.after)
    return page ? context.json(page) : context.json(missing, 404)
  })
  router.post(base + '/events/:id/committee/invitations', authorize, jsonLimit, jsonOnly, async (context) => {
    const event = poraId.safeParse(context.req.param('id'))
    const input = committeeInvitationCreate.safeParse(await context.req.json().catch(() => null))
    if (!event.success || !input.success) return context.json(invalid, 400)
    const role = await context.var.committee.invitationRole(event.data)
    if (!role) return context.json(missing, 404)
    const { email, membershipExpiresAt, divisionId } = input.data
    if ((role === 'division_lead') !== (divisionId !== null)) return context.json(invalid, 400)
    const invitation = await context.var.delegation.issue({
      email, membershipExpiresAt, role, scopeId: role === 'event_lead' ? event.data : divisionId,
    }, event.data)
    return invitation ? context.json(invitation, 201) : context.json({ error: { code: 'conflict' } }, 409)
  })
  router.post(base + '/programs', authorize, jsonLimit, jsonOnly, async (context) => {
    const input = poraProgramCreate.safeParse(await context.req.json().catch(() => null))
    if (!input.success) return context.json(invalid, 400)
    const result = await context.var.pora.createProgram(input.data)
    return result === 'created' || result === 'replayed' ? context.json({ id: input.data.id }, result === 'created' ? 201 : 200)
      : context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })
  router.patch(base + '/programs/:id', authorize, jsonLimit, jsonOnly, async (context) => {
    const id = poraId.safeParse(context.req.param('id'))
    const input = poraProgramUpdate.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !input.success) return context.json(invalid, 400)
    const result = await context.var.pora.updateProgram(id.data, input.data)
    return result === 'updated' ? context.body(null, 204) : context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })
  router.post(base + '/events', authorize, jsonLimit, jsonOnly, async (context) => {
    const input = poraEventCreate.safeParse(await context.req.json().catch(() => null))
    if (!input.success) return context.json(invalid, 400)
    const result = await context.var.pora.createEvent(input.data)
    return result === 'created' || result === 'replayed' ? context.json({ id: input.data.id }, result === 'created' ? 201 : 200)
      : context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })
  router.patch(base + '/events/:id', authorize, jsonLimit, jsonOnly, async (context) => {
    const id = poraId.safeParse(context.req.param('id'))
    const input = poraEventUpdate.safeParse(await context.req.json().catch(() => null))
    if (!id.success || !input.success) return context.json(invalid, 400)
    const result = await context.var.pora.updateEvent(id.data, input.data)
    return result === 'updated' ? context.body(null, 204) : context.json({ error: { code: result } }, result === 'conflict' ? 409 : 404)
  })
  return router
}
