import {useId,useState} from 'react'
import {CampaignAreaCoverage} from './campaign-area-coverage'
import {runtimeCampaignId,runtimeCampaignWorkspace} from '../../../packages/contracts/src/campaign-runtime'
import {
  runtimeCampaignReconciliationPath,runtimeCampaignReconciliationQuery,runtimeCampaignReconciliationResponse,
} from '../../../packages/contracts/src/campaign-reconciliation-runtime'
import {delegationId} from '../../../packages/contracts/src/delegation'
import {DeskSection,DeskState} from './desk-system'
import {dateInput} from './agenda-period'
import {useOfficePage} from './office-page'
import {formatWib} from './wib-display'

type Props={workspaceId:string;mandateId:string;campaignId:string;from:string;toExclusive:string;kind?:string;entryId?:string}
const labels={scheduled:'Rencana dalam rentang',open:'Masih terbuka',completed:'Terealisasi',
  cancelled:'Dibatalkan',inconsistent:'Belum dapat dipastikan'} as const

/** Optional, read-only register comparison. Each selected scope starts closed. */
export function CampaignReconciliationPanel({workspaceId,mandateId,campaignId,from,toExclusive,kind,entryId}:Props) {
  const query=runtimeCampaignReconciliationQuery.safeParse({from,toExclusive,kind,entryId})
  if(!query.success||!runtimeCampaignWorkspace.safeParse(workspaceId).success||
    !delegationId.safeParse(mandateId).success||!runtimeCampaignId.safeParse(campaignId).success)return null
  const campaign=campaignId.toLowerCase()
  const params=new URLSearchParams({from,toExclusive})
  if(query.data.kind)params.set('kind',query.data.kind)
  if(query.data.entryId)params.set('entryId',query.data.entryId.toLowerCase())
  const endpoint=runtimeCampaignReconciliationPath(workspaceId,mandateId,campaign)+'?'+params
  return <ReconciliationScope key={endpoint} workspaceId={workspaceId} mandateId={mandateId} endpoint={endpoint} campaignId={campaign} from={from}
    toExclusive={toExclusive} kind={query.data.kind} entryId={query.data.entryId?.toLowerCase()}/>
}
export default CampaignReconciliationPanel

type Scope={workspaceId:string;mandateId:string;endpoint:string;campaignId:string;from:string;toExclusive:string;kind?:'activity'|'visit';entryId?:string}
function ReconciliationScope(scope:Scope) {
  const id=useId()
  const [open,setOpen]=useState(false)
  const detail=scope.entryId!==undefined
  return <DeskSection title={detail?'Sumber rekonsiliasi entri':'Rekonsiliasi register'} kicker="Rencana dan realisasi"
    action={<button type="button" className="native-secondary" aria-expanded={open} aria-controls={id}
      onClick={()=>setOpen(value=>!value)}>{detail
      ? (open?'Tutup sumber rekonsiliasi':'Buka sumber rekonsiliasi')
      : (open?'Tutup rekonsiliasi':'Buka rekonsiliasi')}</button>}>
    <div id={id}>{open&&<>
      <ReconciliationData {...scope}/>
      {!detail&&<CampaignAreaCoverage {...scope}/>}
    </>}</div>
  </DeskSection>
}

function ReconciliationData({endpoint,campaignId,from,toExclusive,kind,entryId}:Scope) {
  const result=useOfficePage(endpoint,runtimeCampaignReconciliationResponse)
  if(result.loading)return <DeskState kind="loading" title="Memuat rekonsiliasi register…"/>
  if(result.status===403||result.status===404)
    return <DeskState kind="empty" title="Rekonsiliasi tidak tersedia untuk mandat ini."
      detail="Tidak ada hitungan yang ditampilkan."/>
  if(result.status===401)return <DeskState kind="error" title="Sesi berakhir. Masuk kembali untuk melihat rekonsiliasi."/>
  const page=result.page
  if(!page)return <DeskState kind="error" title="Rekonsiliasi belum dapat dimuat."
    action="Coba lagi" onAction={result.refresh}/>
  const source=page.source
  const sourceDay=source?dateInput(new Date(source.plannedAt)):undefined
  const exactSource=entryId
    ? source?.entryId===entryId&&(!kind||source.kind===kind)&&sourceDay!==undefined&&sourceDay>=from&&sourceDay<toExclusive&&
      (source.actualAt===null||source.actualAt<=page.observedAt)
    : source===null
  if(page.campaignId!==campaignId||page.period.from!==from||page.period.toExclusive!==toExclusive||!exactSource)
    return <DeskState kind="error" title="Respons rekonsiliasi tidak cocok dengan pilihan."
      action="Coba lagi" onAction={result.refresh}/>
  if(source) {
    const states={open:'Masih terbuka',completed:'Terealisasi',cancelled:'Dibatalkan',inconsistent:'Belum dapat dipastikan'}
    return <>
      <dl className="desk-cash-ledger" aria-label="Sumber rekonsiliasi entri">
        <div><dt>Status</dt><dd>{states[source.state]}</dd></div>
        <div><dt>Mulai rencana</dt><dd>{formatWib(source.plannedAt)}</dd></div>
        <div><dt>Akhir rencana</dt><dd>{formatWib(source.plannedEndsAt)}</dd></div>
        {source.actualAt&&<div><dt>Waktu realisasi</dt><dd>{formatWib(source.actualAt)}</dd></div>}
      </dl>
      {source.state==='inconsistent'&&<p role="status">Catatan sumber tidak lengkap atau bertentangan. Waktu realisasi tidak ditampilkan.</p>}
      <p className="desk-page-description">Kondisi register per {formatWib(page.observedAt)}.</p>
    </>
  }
  return <>
    <p className="desk-page-description">Mulai rencana {from} hingga sebelum {toExclusive} WIB
      {kind?' · '+(kind==='visit'?'Kunjungan':'Kegiatan'):''}. Hitungan mencakup entri register yang cocok,
      bukan hanya halaman yang dimuat.</p>
    <dl className="desk-cash-ledger" aria-label="Hitungan rekonsiliasi register">
      {Object.entries(labels).map(([key,label])=><div key={key}>
        <dt>{label}</dt><dd>{page.counts[key as keyof typeof labels].toLocaleString('id-ID')}</dd>
      </div>)}
    </dl>
    {page.counts.scheduled===0&&<p role="status">Tidak ada rencana yang cocok pada cakupan ini.</p>}
    {page.dataQuality==='inconsistent_sources'&&<p role="status">
      Catatan sumber tidak lengkap atau bertentangan. Entri tersebut tidak dihitung sebagai realisasi.
    </p>}
    <p className="desk-page-description">Kondisi register per {formatWib(page.observedAt)}.</p>
  </>
}
