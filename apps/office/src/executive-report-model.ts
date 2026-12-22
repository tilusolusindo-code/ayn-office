import type {AgendaEntry,ApprovalsPage,FinancePage,TeamTasksPage} from '@ayn/contracts'
import {agendaDayEntries} from './agenda-period'
import {annualFactCounts} from './annual-period'
import type {AccessMandate} from './access-labels'

export const executiveReportId='executive-report-title'
export function executiveReportMandates(mandates:readonly AccessMandate[]) {
  return mandates.filter(m=>m.eventId===null&&m.divisionId===null&&(m.role==='owner'||m.role==='assistant'))
}
export function reportAgenda(entries:readonly AgendaEntry[],start:Date,end:Date) {
  return agendaDayEntries(entries.filter(item=>item.status==='scheduled'&&item.visibility==='office'),start,end).length
}
export function reportMonthAgenda(
  entries:readonly AgendaEntry[],workspaceId:string,monthKey:string,complete:boolean,
) {
  const year=Number(monthKey.slice(0,4))
  const facts=entries.filter(item=>item.status==='scheduled'&&item.visibility==='office')
    .map(item=>({workspaceId,id:item.id,source:'office_agenda',occurredAtMs:Date.parse(item.startsAt)}))
  const month=annualFactCounts({
    workspaceId,fromYear:year,throughYear:year,cadence:'month',completePeriodKeys:complete?[monthKey]:[],
  },facts).find(item=>item.key===monthKey)
  return month?.observedCount??null
}
export function reportTasks(entries:readonly Pick<TeamTasksPage['entries'][number],'status'|'dueAt'>[],asOf:Date) {
  return {open:entries.filter(item=>item.status!=='completed').length,
    overdue:entries.filter(item=>item.status!=='completed'&&Date.parse(item.dueAt)<+asOf).length,
    submitted:entries.filter(item=>item.status==='submitted').length}
}
export function reportApprovals(entries:readonly Pick<ApprovalsPage['entries'][number],'status'|'reviewAvailable'|'allowedActions'>[]) {
  return entries.filter(item=>item.status==='pending'&&item.reviewAvailable&&
    item.allowedActions.some(action=>action==='approve'||action==='reject')).length
}
export function reportScope(next:unknown) {
  return next!==null?'Halaman pertama saja; bukan total.':'Seluruh hasil pada cakupan ini.'
}
export function reportBalance({income,expense}:Pick<FinancePage,'income'|'expense'>) {
  return BigInt(income)-BigInt(expense)
}
