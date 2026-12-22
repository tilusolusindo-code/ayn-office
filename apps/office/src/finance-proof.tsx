import {OfficeIcon} from './office-icon'
import { financeProofMaxBytes, financeProofView } from '@ayn/contracts'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useOfficePage } from './office-page'

export function FinanceProofPanel({ endpoint }: {endpoint:string}) {
  const [open,setOpen] = useState(false)
  return <div className="desk-file-evidence">
    <div><p className="desk-label">Dokumen pendukung</p><h4>Bukti transaksi</h4></div>
    <button type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Tutup bukti transaksi':'Buka bukti transaksi'}</button>
    {open && <ProofView endpoint={endpoint} />}
  </div>
}

function ProofView({endpoint}:{endpoint:string}) {
  const {page,loading,error,refresh} = useOfficePage(endpoint,financeProofView)
  const [notice,setNotice] = useState('')
  const [busy,setBusy] = useState(false)

  async function upload(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const file = data.get('file')
    if (!(file instanceof File) || !file.size || file.size>financeProofMaxBytes) {
      setNotice('Pilih satu PDF, JPEG, atau PNG maksimal 5 MiB.')
      return
    }
    setBusy(true)
    setNotice('')
    try {
      const response = await fetch(endpoint,{method:'POST',body:data})
      setNotice(response.ok?'Bukti transaksi tersimpan.':response.status===400||response.status===413
        ?'Bukti tidak valid. Gunakan PDF, JPEG, atau PNG maksimal 5 MiB.'
        :'Unggahan belum tersimpan. Periksa akses dan status transaksi.')
      refresh()
    } catch {
      setNotice('Hasil unggahan belum dapat dikonfirmasi. Perbarui bukti transaksi.')
    } finally {setBusy(false)}
  }

  async function download(name:string) {
    setBusy(true)
    setNotice('')
    try {
      const response = await fetch(endpoint+'/download',{cache:'no-store'})
      if (!response.ok || response.headers.get('Content-Type')!=='application/octet-stream') {
        setNotice('Unduhan gagal. Periksa akses dan ketersediaan file.')
        return
      }
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = name
      link.click()
      window.setTimeout(()=>URL.revokeObjectURL(url),1000)
    } catch { setNotice('Unduhan gagal. Coba lagi.') }
    finally { setBusy(false) }
  }

  return <div className="desk-file-evidence-body">
    <button type="button" disabled={busy||loading} onClick={refresh}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Perbarui bukti transaksi</span></button>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Memuat bukti transaksi…</p>}
    {!loading && page && <>
      {page.file ? (page.canDownload
        ? <p><button type="button" className="break-all underline" disabled={busy} onClick={()=>void download(page.file!.name)}>Unduh {page.file.name}</button></p>
        : <p>{page.file.name} · Penyimpanan file belum tersedia.</p>)
        : <p>Belum ada file bukti transaksi.</p>}
      {page.canUpload && <form className="native-register-form" onSubmit={upload}>
        <label>File bukti (PDF, JPEG, PNG; maksimal 5 MiB)
          <input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png" disabled={busy} required />
        </label>
        <button type="submit" disabled={busy}>Unggah bukti transaksi</button>
      </form>}
    </>}
  </div>
}
