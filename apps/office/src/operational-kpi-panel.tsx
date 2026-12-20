import {operationalKpiPath,operationalKpiResponse} from '../../../packages/contracts/src/operational-kpis'
import {useState} from 'react'
import {DeskSection,DeskState} from './desk-system'
import {useOfficePage} from './office-page'
import {formatWib} from './wib-display'

const labels={
  agenda:'Agenda kantor terjadwal menurut waktu mulai',
  tasks:'Tugas yang dibuat dalam periode dan kini selesai',
  pora:'Kegiatan PORA selesai menurut waktu mulai',
  campaign:'Rekaman penyelesaian register Campaign menurut waktu realisasi',
  finance:'Posting buku organisasi menurut tanggal posting (di luar buku kegiatan)',
  secretariat:'Entri register menurut tanggal surat',
} as const
type Scope={workspaceId:string;mandateId:string;from:string;toExclusive:string}

function ReadKpis({workspaceId,mandateId,from,toExclusive}:Scope) {
  const result=useOfficePage(operationalKpiPath(workspaceId,{mandateId,from,toExclusive}),operationalKpiResponse)
  const page=result.page
  if(result.loading)return <DeskState kind="loading" title="Memuat indikator…"/>
  if(!page||page.from!==from||page.toExclusive!==toExclusive)
    return <DeskState kind="error" title="Indikator belum tersedia" action="Coba lagi" onAction={result.refresh}/>
  return <>
    <p className="desk-page-description">Periode WIB: {from} sampai sebelum {toExclusive} · diperiksa{' '}
      <time dateTime={page.observedAt}>{formatWib(page.observedAt)}</time>.</p>
    <p className="desk-page-description">Data kini sesuai mandat, bukan snapshot historis. Indikator tidak dijumlahkan lintas sumber.</p>
    <dl className="desk-cash-ledger">{page.metrics.map(m=><div key={m.id}><dt>{labels[m.id]}</dt>
      <dd>{m.state==='observed'?m.value.toLocaleString('id-ID'):m.state==='restricted'?'Tidak dicakup mandat':'Belum tersedia'}</dd></div>)}</dl>
  </>
}
export default function OperationalKpiPanel(scope:Scope) {
  const [open,setOpen]=useState(false)
  return <DeskSection title="Indikator operasional" kicker="Mandat aktif · WIB"
    action={<button className="native-secondary" type="button" aria-expanded={open} onClick={()=>setOpen(value=>!value)}>
      {open?'Tutup indikator':'Lihat indikator operasional'}
    </button>}>
    {open&&<ReadKpis {...scope}/>}
  </DeskSection>
}
