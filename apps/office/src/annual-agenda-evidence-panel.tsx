import {annualAgendaEvidencePath,annualAgendaEvidenceResponse} from '../../../packages/contracts/src/annual-agenda-evidence'
import {useState} from 'react'
import {DeskState} from './desk-system'
import {useOfficePage} from './office-page'
import {formatWib} from './wib-display'

type Scope={workspaceId:string;mandateId:string;artifactId:string;year:number}
const integer=new Intl.NumberFormat('id-ID')

export function AnnualAgendaEvidencePanel(scope:Scope) {
  const [open,setOpen]=useState(false)
  return <div>
    <button type="button" className="native-secondary" aria-expanded={open} onClick={()=>setOpen(value=>!value)}>
      {open?'Tutup bukti tahunan':'Lihat bukti tahunan'}
    </button>
    {open&&<AnnualEvidence {...scope}/>}
  </div>
}

function AnnualEvidence({workspaceId,mandateId,artifactId,year}:Scope) {
  const result=useOfficePage(annualAgendaEvidencePath(workspaceId,artifactId)+'?'+new URLSearchParams({mandateId}),annualAgendaEvidenceResponse)
  const page=result.page
  if(result.loading)return <DeskState kind="loading" title="Memuat bukti tahunan…"/>
  if(!page||page.year!==year||page.agenda.id!==artifactId)
    return <DeskState kind="error" title="Bukti tahunan belum tersedia" detail={result.error||undefined} action="Coba lagi" onAction={result.refresh}/>
  return <section aria-label={'Bukti tahunan '+year+' WIB'}>
    <h4>Bukti tahunan {year} (WIB)</h4>
    <p>Arsip Agenda dan cakupan LPJ adalah bukti terpisah. Tampilan ini bukan laporan gabungan final atau ukuran dampak.</p>
    <dl className="desk-cash-ledger">
      <div><dt>Agenda kantor terjadwal dalam arsip final</dt><dd>{integer.format(page.agenda.total)}</dd></div>
      <div><dt>Kegiatan PORA selesai menurut waktu mulai WIB</dt><dd>{integer.format(page.pora.completed)}</dd></div>
      <div><dt>LPJ final terverifikasi saat diperiksa</dt><dd>{integer.format(page.pora.verifiedFinal)}</dd></div>
      <div><dt>LPJ belum terverifikasi</dt><dd>{integer.format(page.pora.notVerified)}</dd></div>
      <div><dt>LPJ yang final setelah tangkapan Agenda</dt><dd>{integer.format(page.pora.finalizedAfterAgendaCapture)}</dd></div>
    </dl>
    <p>Arsip Agenda direkam <time dateTime={page.agenda.capturedAt}>{formatWib(page.agenda.capturedAt)}</time>. Cakupan LPJ diperiksa{' '}
      <time dateTime={page.observedAt}>{formatWib(page.observedAt)}</time> dan dapat berubah tanpa mengubah arsip Agenda.</p>
  </section>
}
