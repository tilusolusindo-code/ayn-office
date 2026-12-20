import type {DelegatedInvitationList} from '@ayn/contracts'
type Entry=DelegatedInvitationList['entries'][number]
export type HandoverHistoryFilter='all'|'handover'|'pending'

export function handoverContinuity(entries:readonly Entry[],filter:HandoverHistoryFilter) {
  const handovers=entries.filter(item=>item.replacesMandateId!==null)
  const pending=handovers.filter(item=>item.status==='active')
  const accepted=handovers.filter(item=>item.status==='accepted').length
  const closed=handovers.length-pending.length-accepted
  const visible=filter==='all'?entries:filter==='handover'?handovers:pending.toSorted((a,b)=>
    Date.parse(a.expiresAt)-Date.parse(b.expiresAt)||a.id.localeCompare(b.id))
  return {visible,pending:pending.length,accepted,closed}
}
