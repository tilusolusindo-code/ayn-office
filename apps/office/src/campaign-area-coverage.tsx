import {useId,useState} from 'react'
import {runtimeCampaignAreaCoverage,runtimeCampaignAreaCoverageQuery} from '../../../packages/contracts/src/campaign-area-coverage'
import {runtimeCampaignReconciliationPath} from '../../../packages/contracts/src/campaign-reconciliation-runtime'
import {DeskSection,DeskState} from './desk-system'
import {useOfficePage} from './office-page'
import {formatWib} from './wib-display'

type Props={workspaceId:string;mandateId:string;campaignId:string;from:string;toExclusive:string;kind?:'activity'|'visit'}

export function CampaignAreaCoverage(props:Props) {
  const {workspaceId,mandateId,campaignId,from,toExclusive,kind}=props
  const id=useId()
  const [open,setOpen]=useState(false)
  const eligible=runtimeCampaignAreaCoverageQuery.safeParse({from,toExclusive,kind}).success
  const params=new URLSearchParams({from,toExclusive})
  if(kind)params.set('kind',kind)
  const endpoint=runtimeCampaignReconciliationPath(workspaceId,mandateId,campaignId).replace(/\/reconciliation$/,'/area-coverage')+'?'+params
  return <DeskSection title="Cakupan lokasi kegiatan" kicker="Tautan Agenda · Katalog sintetis"
    action={eligible?<button type="button" className="native-secondary" aria-expanded={open} aria-controls={id}
      onClick={()=>setOpen(value=>!value)}>{open?'Tutup cakupan lokasi':'Lihat cakupan lokasi'}</button>:undefined}>
    <p className="desk-page-description">Hanya entri selesai yang tertaut ke Agenda kantor dengan lokasi katalog saat ini. Bukan bukti kunjungan historis.</p>
    {!eligible&&<p role="status">Pilih rentang 1–32 hari WIB untuk rincian per wilayah.</p>}
    <div id={id}>{eligible&&open&&<CoverageData endpoint={endpoint} campaignId={campaignId} from={from} toExclusive={toExclusive} kind={kind}/>}</div>
  </DeskSection>
}

function CoverageData({endpoint,campaignId,from,toExclusive,kind}:{
  endpoint:string;campaignId:string;from:string;toExclusive:string;kind?:'activity'|'visit'
}) {
  const result=useOfficePage(endpoint,runtimeCampaignAreaCoverage)
  if(result.loading)return <DeskState kind="loading" title="Memuat cakupan lokasi…"/>
  if(result.status===403||result.status===404)return <DeskState kind="empty" title="Cakupan lokasi tidak tersedia untuk mandat ini."/>
  const page=result.page
  if(!page||page.campaignId!==campaignId||page.period.from!==from||page.period.toExclusive!==toExclusive||page.kind!==(kind??null))
    return <DeskState kind="error" title="Cakupan lokasi belum dapat dimuat." detail={result.error||undefined} action="Coba lagi" onAction={result.refresh}/>
  const states={
    current_links_complete:'Seluruh entri selesai memiliki lokasi katalog yang dapat dihitung.',
    partially_attributable:'Cakupan lokasi belum lengkap.',
    no_attributable_links:'Belum ada tautan lokasi yang memenuhi syarat.',
    no_completed_entries:'Tidak ada entri selesai pada rentang ini.',
    location_scope_unavailable:'Mandat ini tidak dapat melihat rincian lokasi.',
    register_evidence_inconsistent:'Catatan sumber belum konsisten. Rincian lokasi tidak ditampilkan.',
  }
  return <>
    <p role="status" className="desk-page-description">{states[page.state]}</p>
    <dl className="desk-cash-ledger" aria-label="Cakupan lokasi register">
      <div><dt>Entri selesai</dt><dd>{page.completedEntries}</dd></div>
      {page.unattributedEntries!==null&&<div><dt>Lokasi belum terverifikasi</dt><dd>{page.unattributedEntries}</dd></div>}
      {page.cells?.map(cell=><div key={cell.area}><dt>{cell.area==='north'?'Utara':'Selatan'}</dt><dd>{cell.count??'Belum diketahui'}</dd></div>)}
    </dl>
    <p className="desk-page-description">Lokasi tautan saat diperiksa: {formatWib(page.observedAt)}.</p>
  </>
}
