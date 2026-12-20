import type {ExecutiveBriefingRuntime as Briefing} from '@ayn/contracts'

export type {ExecutiveBriefingRuntime as Briefing} from '@ayn/contracts'
type Signal = {id:'overdue'|'review';count:number;fact:string;caption:string;destination:'team-office-title'|'approval-title';action:string}

/** Read-only prompts based strictly on full, scoped totals. Zero and unavailable are different. */
export function executiveBriefingSignals(briefing:Briefing|undefined) {
  if(!briefing)return {state:'unavailable'} as const
  const signals:Signal[]=[]
  if(briefing.tasks.overdue>0)signals.push({
    id:'overdue',count:briefing.tasks.overdue,fact:'Tugas belum selesai melewati tenggat',
    caption:'Hitungan mencakup tugas yang dapat dilihat, bukan izin untuk mengubahnya.',
    destination:'team-office-title',action:'Periksa tugas',
  })
  if(briefing.approvals.pendingReview>0)signals.push({
    id:'review',count:briefing.approvals.pendingReview,fact:'Pengajuan menunggu keputusan Anda',
    caption:'Buka antrean untuk meninjau pengajuan. Keputusan tetap Anda buat secara manual.',
    destination:'approval-title',action:'Tinjau pengajuan',
  })
  return {state:'ready',signals} as const
}
