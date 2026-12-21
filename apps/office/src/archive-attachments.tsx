import {OfficeIcon} from './office-icon'
import { archiveAttachmentLimit, archiveAttachmentMaxBytes } from '@ayn/contracts'
import type { ArchiveAttachmentPage } from '@ayn/contracts'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useOfficePage } from './office-page'
import {
  attachmentPageSchema,blockedUploadMessage,canOpenGatewayFile,gatewayReadFailure,gatewayReason,gatewayStatusHint,
  gatewayStatusLabel,gatewayUploadFailure,validateGatewayUpload,
} from './archive-attachment-status'
import type { GatewayEntry,GatewayPage } from './archive-attachment-status'

export function ArchiveAttachments({endpoint,version}:{endpoint:string;version:number}) {
  const [open,setOpen] = useState(false)
  return <section className="desk-file-evidence" aria-label="Lampiran arsip">
    <div><p className="desk-label">Arsip dokumen</p><h4>Lampiran versi {version}</h4></div>
    <button type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Tutup lampiran arsip':'Buka lampiran arsip'}</button>
    {open && <AttachmentList key={version} endpoint={endpoint+'/attachments'} version={version} />}
  </section>
}

type ListProps={endpoint:string;search:string;refresh:()=>void;loading:boolean}

function AttachmentList({endpoint,version}:{endpoint:string;version:number}) {
  const search = '?version='+version
  const {page,loading,error,refresh} = useOfficePage(endpoint+search,attachmentPageSchema)
  const shared={endpoint,search,refresh,loading}
  // The page survives a refresh, so the child stays mounted and keeps its notice and open preview.
  if (page?.mode==='gateway') return <GatewayAttachments {...shared} page={page.page} />
  if (page?.mode==='legacy') return <LegacyAttachments {...shared} page={page.page} />
  return <div className="desk-file-evidence-body">
    <button type="button" disabled={loading} onClick={refresh}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Perbarui lampiran arsip</span></button>
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Memuat lampiran…</p>}
  </div>
}

/**
 * Passive archive gateway candidate: TXT only, every file is quarantined first, and only a sealed copy may be
 * previewed or downloaded. The server decides which entries this role may see; the UI never offers a bypass.
 */
function GatewayAttachments({endpoint,search,page,refresh,loading}:ListProps & {page:GatewayPage}) {
  const [id,setId] = useState(()=>crypto.randomUUID())
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState('')
  const [previewId,setPreviewId] = useState<string>()
  const previewEntry = page.entries.find(file=>file.id===previewId && canOpenGatewayFile(file.status))

  async function upload(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form=event.currentTarget
    const data=new FormData(form)
    const file=data.get('file')
    if (!(file instanceof File)) {
      setNotice('Pilih file TXT terlebih dahulu.')
      return
    }
    const invalid=validateGatewayUpload(file)
    if (invalid) {
      setNotice(invalid)
      return
    }
    setBusy(true)
    setNotice('')
    data.set('id',id)
    try {
      const response=await fetch(endpoint+search,{method:'POST',body:data})
      if (response.status===201) {
        setNotice('Lampiran lolos pemeriksaan dan tersegel.')
        form.reset()
        setId(crypto.randomUUID())
      } else if (response.status===200) {
        setNotice('Lampiran identik sudah tercatat sebelumnya.')
        form.reset()
        setId(crypto.randomUUID())
      } else if (response.status===422) {
        setNotice(blockedUploadMessage(await response.json().catch(()=>null)))
        form.reset()
        setId(crypto.randomUUID())
      } else {
        setNotice(gatewayUploadFailure(response.status))
        // A conflict means this upload ID is spent; other failures keep it so a retry stays idempotent.
        if (response.status===409) setId(crypto.randomUUID())
      }
      refresh()
    } catch {setNotice('Penyimpanan belum terkonfirmasi. Perbarui lampiran untuk memeriksa.')}
    finally {setBusy(false)}
  }

  async function download(file:GatewayEntry) {
    setBusy(true)
    setNotice('')
    try {
      const response=await fetch(endpoint+'/'+file.id+'/download'+search,{cache:'no-store'})
      if (!response.ok) {
        setNotice(gatewayReadFailure(response.status,'download'))
        if (response.status===404||response.status===503) refresh()
        return
      }
      if (response.headers.get('Content-Type')!=='application/octet-stream') {
        setNotice(gatewayReadFailure(0,'download'))
        return
      }
      // Explicit, user-requested download only. Previews never use blobs of the original bytes.
      const url=URL.createObjectURL(await response.blob())
      const link=document.createElement('a')
      link.href=url
      link.download=file.name
      link.click()
      window.setTimeout(()=>URL.revokeObjectURL(url),1000)
    } catch {setNotice('Unduhan gagal. Coba lagi.')}
    finally {setBusy(false)}
  }

  return <div className="desk-file-evidence-body">
    <button type="button" disabled={busy||loading} onClick={refresh}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Perbarui lampiran arsip</span></button>
    {notice && <p role="status">{notice}</p>}
    {loading && <p role="status">Memuat lampiran…</p>}
    <p className="register-meta">{page.entries.length} lampiran untuk versi ini · hanya TXT UTF-8 hingga 64 KiB; setiap file diperiksa di karantina sebelum dapat dibuka.</p>
    {page.entries.length===0 && <p className="register-meta">Belum ada lampiran yang dapat Anda lihat untuk versi ini.</p>}
    {page.entries.length>0 && <ul className="desk-file-gateway-list">{page.entries.map((file)=>{
      const reason=gatewayReason(file.reason)
      const sealed=canOpenGatewayFile(file.status)
      return <li key={file.id} className="desk-file-entry-gateway" data-status={file.status}>
        <span className="desk-file-name">{file.name} · {Math.ceil(file.size/1024)} KiB</span>
        <span className="desk-file-status" data-status={file.status}>Status: {gatewayStatusLabel[file.status]}</span>
        <span className="register-meta">{gatewayStatusHint[file.status]}{reason?' '+reason:''}{file.checkedAt?' Diperiksa '+checkedLabel(file.checkedAt)+'.':''}</span>
        {sealed && <span className="desk-file-actions">
          <button type="button" disabled={busy||loading} aria-pressed={previewId===file.id}
            onClick={()=>setPreviewId(previewId===file.id?undefined:file.id)}>Pratinjau {file.name}</button>
          <button type="button" disabled={busy||loading} onClick={()=>void download(file)}>Unduh {file.name}</button>
        </span>}
      </li>
    })}</ul>}
    {previewEntry && <div className="desk-file-preview-frame">
      <p className="desk-label">Pratinjau pasif · {previewEntry.name}</p>
      {/* Empty sandbox = no scripts, no same-origin, no forms, no popups. The body is static server-escaped HTML. */}
      <iframe className="desk-file-preview" title={'Pratinjau '+previewEntry.name} sandbox="" referrerPolicy="no-referrer"
        src={endpoint+'/'+previewEntry.id+'/preview'+search} />
      <p className="register-meta">Jika pratinjau kosong atau berisi pesan galat, perbarui lampiran: akses atau status mungkin berubah.</p>
      <button type="button" onClick={()=>setPreviewId(undefined)}>Tutup pratinjau</button>
    </div>}
    {page.canUpload && <form className="native-register-form" onSubmit={upload}>
      <label>File lampiran arsip (TXT UTF-8, maks. 64 KiB)<input name="file" type="file" accept=".txt,text/plain"
        onChange={()=>setId(crypto.randomUUID())} disabled={busy} required /></label>
      <button type="submit" disabled={busy}>Unggah lampiran arsip</button>
    </form>}
  </div>
}

function checkedLabel(value:string) {
  return new Date(value).toLocaleString('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'medium',timeStyle:'short'})+' WIB'
}

/** Default Worker path: unchanged legacy archive attachments (PDF/PNG/JPEG/TXT, 5 MiB). */
function LegacyAttachments({endpoint,search,page,refresh,loading}:ListProps & {page:ArchiveAttachmentPage}) {
  const [id,setId] = useState(()=>crypto.randomUUID())
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState('')

  async function upload(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form=event.currentTarget
    const data=new FormData(form)
    const file=data.get('file')
    if (!(file instanceof File) || !file.size || file.size>archiveAttachmentMaxBytes) {
      setNotice('Pilih PDF, PNG, JPEG, atau TXT maksimal 5 MiB.')
      return
    }
    setBusy(true)
    setNotice('')
    data.set('id',id)
    try {
      const response=await fetch(endpoint+search,{method:'POST',body:data})
      if (response.ok) {
        setNotice('Lampiran tersimpan.')
        form.reset()
        setId(crypto.randomUUID())
      } else {
        setNotice(response.status===400||response.status===413?'Jenis atau ukuran file tidak didukung.':'Lampiran belum tersimpan. Periksa versi dan akses.')
      }
      refresh()
    } catch {setNotice('Penyimpanan belum terkonfirmasi. Perbarui lampiran untuk memeriksa.')}
    finally {setBusy(false)}
  }

  async function download(id:string,name:string) {
    setBusy(true)
    setNotice('')
    try {
      const response=await fetch(endpoint+'/'+id+'/download'+search,{cache:'no-store'})
      if (!response.ok || response.headers.get('Content-Type')!=='application/octet-stream') {
        setNotice('Unduhan gagal. Periksa akses dan ketersediaan file.')
        return
      }
      const url=URL.createObjectURL(await response.blob())
      const link=document.createElement('a')
      link.href=url
      link.download=name
      link.click()
      window.setTimeout(()=>URL.revokeObjectURL(url),1000)
    } catch {setNotice('Unduhan gagal. Coba lagi.')}
    finally {setBusy(false)}
  }

  return <div className="desk-file-evidence-body">
    <button type="button" disabled={busy||loading} onClick={refresh}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Perbarui lampiran arsip</span></button>
    {notice && <p role="status">{notice}</p>}
    {loading && <p role="status">Memuat lampiran…</p>}
    {!loading && <>
      <p className="register-meta">{page.entries.length}/{archiveAttachmentLimit} lampiran untuk versi ini</p>
      {page.entries.length>0 && <ul>{page.entries.map((file)=><li key={file.id} className="desk-file-entry">
        {page.canDownload?<button type="button" disabled={busy} onClick={()=>void download(file.id,file.name)}>Unduh {file.name}</button>:file.name}
        {' · '}Versi {file.version} · {Math.ceil(file.size/1024)} KiB
      </li>)}</ul>}
      {page.canUpload && <form className="native-register-form" onSubmit={upload}>
        <label>File lampiran arsip (maks. 5 MiB)<input name="file" type="file" accept=".pdf,.png,.jpg,.jpeg,.txt"
          onChange={()=>setId(crypto.randomUUID())} disabled={busy} required /></label>
        <button type="submit" disabled={busy}>Unggah lampiran arsip</button>
      </form>}
    </>}
  </div>
}
