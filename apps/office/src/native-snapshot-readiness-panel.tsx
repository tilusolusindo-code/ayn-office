import {nativeSnapshotReadinessPath,nativeSnapshotReadinessQuery,nativeSnapshotReadinessResponse} from '@ayn/contracts'
import type {NativeSnapshotReadinessResponse} from '@ayn/contracts'
import {useState} from 'react'
import {dateInput} from './agenda-period'
import {DeskSection,DeskState} from './desk-system'
import {useOfficePage} from './office-page'
import {formatWib} from './wib-display'

type Scope={workspaceId:string;mandateId:string}

const stateCopy={
  not_due:'Batas tangkapan untuk tanggal ini belum tiba.',
  timestamps_inconsistent:'Waktu perubahan Agenda perlu diperiksa. Kesiapan tidak dapat disimpulkan.',
  post_cutoff_change_observed:'Ada perubahan Agenda kantor pada atau setelah batas tangkapan. Belum terbukti apakah perubahan itu memengaruhi periode ini.',
  source_attestation_missing:'Kelengkapan sumber dan riwayat Agenda pada batas tangkapan belum terbukti.',
} satisfies Record<NativeSnapshotReadinessResponse['status'],string>
const phaseCopy={
  before_capture:'Sebelum batas tangkapan',capture_due:'Batas tangkapan telah tiba',
  publication_due:'Batas publikasi telah tiba',
} satisfies Record<NativeSnapshotReadinessResponse['phase'],string>

export function NativeSnapshotReadinessPanel({workspaceId,mandateId}:Scope) {
  return <ReadinessScope key={JSON.stringify([workspaceId,mandateId])} workspaceId={workspaceId} mandateId={mandateId}/>
}
function ReadinessScope({workspaceId,mandateId}:Scope) {
  const [open,setOpen]=useState(false)
  return <DeskSection title="Kesiapan snapshot harian" kicker="Agenda kantor · WIB"
    action={<button type="button" className="native-secondary" aria-expanded={open} onClick={()=>setOpen(value=>!value)}>
      {open?'Tutup pemeriksaan':'Periksa kesiapan'}
    </button>}>
    <p className="desk-page-description">Batas rancangan: tangkapan 03.00 WIB, publikasi 06.00 WIB. Ini pemeriksaan sumber, bukan otomatisasi atau penerbitan.</p>
    {open&&<ReadinessStatus workspaceId={workspaceId} mandateId={mandateId}/>}
  </DeskSection>
}

function ReadinessStatus({workspaceId,mandateId}:Scope) {
  const [date,setDate]=useState(()=>dateInput(new Date()))
  const [draft,setDraft]=useState(date)
  const input=nativeSnapshotReadinessQuery.shape.date.safeParse(draft)
  const status=useOfficePage(nativeSnapshotReadinessPath(workspaceId,mandateId,date),nativeSnapshotReadinessResponse)
  const report=status.page?.businessDate===date?status.page:undefined
  return <>
    <form className="agenda-actions" onSubmit={event=>{
      event.preventDefault()
      if(!input.success)return
      if(input.data===date)status.refresh()
      else setDate(input.data)
    }}>
      <label>Tanggal bisnis WIB <input type="date" value={draft} min="2000-01-01" max="2099-12-31" required
        onChange={event=>setDraft(event.target.value)}/></label>
      <button type="submit" className="native-secondary" disabled={!input.success}>Tampilkan pemeriksaan</button>
    </form>
    <p className="desk-page-description">Tanggal bisnis memeriksa hari WIB sebelumnya, sebelum pukul 00.00 WIB pada tanggal pilihan.</p>
    {status.loading?<DeskState kind="loading" title="Memeriksa sumber Agenda…"/>:
      status.status===404?<DeskState kind="empty" title="Pemeriksaan belum tersedia untuk cakupan ini"
        detail="Belum ada status atau angka yang dapat ditampilkan."/>:
      !report?<DeskState kind="error" title={status.status===401?'Sesi berakhir. Masuk kembali untuk melanjutkan.':'Pemeriksaan belum dapat dimuat'}
        detail={status.status===401?undefined:status.error||'Tanggal respons tidak cocok dengan tanggal pilihan.'}
        action={status.status===401?undefined:'Coba lagi'} onAction={status.refresh}/>:
      <ReadinessEvidence report={report}/>}
  </>
}

function ReadinessEvidence({report}: {report:NativeSnapshotReadinessResponse}) {
  return <>
    <p className="desk-page-description" role="status"><strong>{phaseCopy[report.phase]}.</strong> {stateCopy[report.status]}</p>
    <dl className="desk-cash-ledger">
      <div><dt>Batas tangkapan (rancangan)</dt><dd><time dateTime={report.captureDueAt}>{formatWib(report.captureDueAt)}</time></dd></div>
      <div><dt>Batas publikasi (rancangan)</dt><dd><time dateTime={report.publicationDueAt}>{formatWib(report.publicationDueAt)}</time></dd></div>
      <div><dt>Waktu pemeriksaan sumber</dt><dd><time dateTime={report.checkedAt}>{formatWib(report.checkedAt)}</time></dd></div>
    </dl>
    <p className="desk-page-description">Tidak ada angka historis atau publikasi yang terverifikasi dari pemeriksaan ini. Status hanya berdasarkan keadaan Agenda kantor yang terlihat saat ini, bukan riwayat, layanan provider, atau bukti jadwal berjalan.</p>
    <p className="desk-page-description">Masih diperlukan bukti kelengkapan sumber, keadaan Agenda sebelum batas, serta tanda terima tangkapan dan publikasi yang tervalidasi.</p>
  </>
}
