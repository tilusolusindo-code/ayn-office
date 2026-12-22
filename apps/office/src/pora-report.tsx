import {OfficeIcon} from './office-icon'
import { ArchiveAttachments } from './archive-attachments'
import { poraReportDraft, poraReportView } from '@ayn/contracts'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useOfficePage } from './office-page'

const rupiah = new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0})

export function PoraReport({ endpoint }: { endpoint: string }) {
  const { page, loading, error, refresh } = useOfficePage(endpoint, poraReportView)
  const [busy,setBusy] = useState(false)
  const [feedback,setFeedback] = useState('')
  const [confirm,setConfirm] = useState(false)
  const report = page?.report
  async function send(path: string, method: 'PUT' | 'POST', body: object) {
    setBusy(true)
    setFeedback('')
    try {
      const response = await fetch(path,{ method, headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) })
      if (response.ok) {
        setFeedback(method === 'PUT' ? 'Draf LPJ tersimpan.' : 'LPJ disahkan.')
        setConfirm(false)
        refresh()
      } else {
        setFeedback('Perubahan belum tersimpan. Periksa versi dan kewenangan terkini.')
      }
    } catch {
      setFeedback('Hasil belum dapat dikonfirmasi. Muat ulang LPJ untuk memeriksa.')
    } finally {
      setBusy(false)
    }
  }

  async function download(version:number) {
    setBusy(true)
    setFeedback('')
    try {
      const response = await fetch(endpoint+'/pdf',{
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({version}),
      })
      if (!response.ok || response.headers.get('Content-Type')!=='application/pdf') {
        setFeedback(response.status===422?'Font PDF belum mendukung beberapa karakter LPJ.':'Unduhan gagal. Periksa versi dan akses LPJ.')
        return
      }
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = 'lpj-v'+version+'.pdf'
      link.click()
      window.setTimeout(()=>URL.revokeObjectURL(url),1000)
    } catch { setFeedback('Unduhan gagal. Coba lagi.') }
    finally { setBusy(false) }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const input = poraReportDraft.safeParse({ ...Object.fromEntries(new FormData(event.currentTarget)), version:report?.version ?? 0 })
    if (input.success) void send(endpoint,'PUT',input.data)
    else setFeedback('Isi hasil kegiatan dan evaluasi.')
  }

  return <section className="ops-report" aria-label="Laporan pertanggungjawaban">
    <div className="agenda-heading"><h5>LPJ event</h5>
      <button type="button" disabled={busy||loading} onClick={()=>{setConfirm(false);refresh()}}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Muat ulang LPJ</span></button>
    </div>
    {feedback && <p role="status">{feedback}</p>}
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Memuat LPJ…</p>}
    {!loading && page && <>
      {!report && <p>Belum ada LPJ. PA dapat mencatat hasil dan evaluasi kegiatan.</p>}
      {report && <p>{report.status === 'draft' ? 'Draf' : 'Disahkan'} · Versi {report.version}</p>}
      {page.canEdit ? <form className="native-ops-report-form" key={report?.version ?? 0} onSubmit={save}>
        <fieldset className="agenda-fields" disabled={busy}>
          <label className="agenda-span">Hasil kegiatan<textarea name="results" rows={2} required maxLength={1500} defaultValue={report?.results} /></label>
          <label className="agenda-span">Evaluasi kegiatan<textarea name="evaluation" rows={2} required maxLength={1500} defaultValue={report?.evaluation} /></label>
          <label className="agenda-span">Tindak lanjut<textarea name="followUp" rows={2} maxLength={1000} defaultValue={report?.followUp} /></label>
        </fieldset>
        <button type="submit" className="agenda-primary" disabled={busy}>Simpan draf LPJ</button>
      </form> : report && <dl>
        <dt>Hasil kegiatan</dt><dd className="agenda-notes">{report.results}</dd>
        <dt>Evaluasi kegiatan</dt><dd className="agenda-notes">{report.evaluation}</dd>
        {report.followUp && <><dt>Tindak lanjut</dt><dd className="agenda-notes">{report.followUp}</dd></>}
      </dl>}
      {page.finance && <section className="ops-recon" aria-label="Realisasi keuangan saat pengesahan">
        <h6>Realisasi keuangan saat pengesahan</h6>
        <dl>
          <dt>Anggaran disetujui</dt><dd>{rupiah.format(BigInt(page.finance.approvedBudget))}</dd>
          <dt>Pemasukan tercatat</dt><dd>{rupiah.format(BigInt(page.finance.acceptedIncome))}</dd>
          <dt>Pengeluaran tercatat</dt><dd>{rupiah.format(BigInt(page.finance.acceptedExpense))}</dd>
          <dt>Pengeluaran direkonsiliasi</dt><dd>{rupiah.format(BigInt(page.finance.reconciledExpense))}</dd>
          <dt>Sisa anggaran</dt><dd>{rupiah.format(BigInt(page.finance.approvedBudget)-BigInt(page.finance.acceptedExpense))}</dd>
        </dl>
      </section>}
      {report && <ArchiveAttachments endpoint={endpoint} version={report.version} />}
      {report?.status==='final' && <button type="button" disabled={busy} onClick={()=>void download(report.version)}>Unduh PDF LPJ</button>}
      {page.canApprove && report && (confirm
        ? <div className="agenda-actions">
          <p>Pengesahan mengunci LPJ dan menyimpan angka buku kas event pada saat ini.</p>
          <button type="button" disabled={busy} onClick={()=>void send(endpoint+'/approve','POST',{version:report.version})}>Ya, sahkan LPJ</button>
          <button type="button" disabled={busy} onClick={()=>setConfirm(false)}>Batal</button>
        </div>
        : <button type="button" onClick={()=>setConfirm(true)}>Sahkan LPJ</button>)}
    </>}
  </section>
}
