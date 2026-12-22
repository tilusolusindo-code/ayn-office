import {OfficeIcon} from './office-icon'
import {
  archiveAttachmentLimit, archiveAttachmentMaxBytes, archiveAttachmentView, passiveArchiveHoldResponse, passiveArchiveMaxBytes,
  passiveArchiveResealResponse, passiveArchiveUploadResponse,
} from '@ayn/contracts'
import type { ArchiveAttachmentView, PassiveArchiveReason, PassiveArchiveView } from '@ayn/contracts'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useOfficePage } from './office-page'
import { formatWib } from './wib-display'

export function ArchiveAttachments({endpoint,version}:{endpoint:string;version:number}) {
  const [open,setOpen] = useState(false)
  return <section className="desk-file-evidence" aria-label="Lampiran arsip">
    <div><p className="desk-label">Arsip dokumen</p><h4>Lampiran versi {version}</h4></div>
    <button type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Tutup lampiran arsip':'Buka lampiran arsip'}</button>
    {open && <AttachmentList key={version} endpoint={endpoint+'/attachments'} version={version} />}
  </section>
}

// The same URLs serve either the legacy archive or the opt-in passive gateway; the page shape decides.
function AttachmentList({endpoint,version}:{endpoint:string;version:number}) {
  const search = '?version='+version
  const result = useOfficePage(endpoint+search,archiveAttachmentView)
  if (result.page?.kind==='passive') {
    return <PassiveAttachments endpoint={endpoint} search={search} page={result.page.page} loading={result.loading} refresh={result.refresh} />
  }
  const legacy = result.page?.kind==='legacy' ? result.page.page : undefined
  return <LegacyAttachments endpoint={endpoint} search={search} page={legacy} loading={result.loading} error={result.error} refresh={result.refresh} />
}

type LegacyPage = Extract<ArchiveAttachmentView,{kind:'legacy'}>['page']

function LegacyAttachments({endpoint,search,page,loading,error,refresh}:{
  endpoint:string;search:string;loading:boolean;error:string;refresh:()=>void;page:LegacyPage|undefined
}) {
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
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Memuat lampiran…</p>}
    {page && !loading && <>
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

const statusLabel={
  quarantined:'Menunggu pemeriksaan',sealed:'Tersegel · aman dipratinjau',blocked:'Ditolak',failed:'Gagal diperiksa',
} as const
const reasonLabel:Record<PassiveArchiveReason,string> = {
  invalid_name:'nama file tidak diizinkan',invalid_mime:'jenis file tidak didukung',invalid_size:'ukuran file tidak sesuai',
  invalid_utf8:'isi bukan teks UTF-8',unsafe_text:'isi memuat pola yang tidak diizinkan',
  storage:'penyimpanan privat belum tersedia',integrity:'pemeriksaan integritas gagal',
}

// Sealed-copy view. The browser never holds the original bytes: preview is the server's passive
// document in a script-less opaque-origin frame, and download is an explicit, separate navigation.
function PassiveAttachments({endpoint,search,page,loading,refresh}:{
  endpoint:string;search:string;page:PassiveArchiveView;loading:boolean;refresh:()=>void
}) {
  const [id,setId] = useState(()=>crypto.randomUUID())
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState('')
  const [previewId,setPreviewId] = useState<string>()
  const [confirmReseal,setConfirmReseal] = useState<string>()
  const shown = page.entries.find((file)=>file.id===previewId && file.status==='sealed')

  // Owner-only controls: the server decides authorization (others get 404); `legalHold` is only present for owners.
  async function setHold(file:PassiveArchiveView['entries'][number]) {
    const hold=!file.legalHold
    setBusy(true)
    setNotice('')
    try {
      const response=await fetch(endpoint+'/'+file.id+'/hold'+search,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({hold})})
      const body=response.ok?passiveArchiveHoldResponse.safeParse(await response.json().catch(()=>null)):null
      if (body?.success) setNotice(body.data.legalHold?'Legal hold dipasang untuk '+file.name+'.':'Legal hold dilepas untuk '+file.name+'.')
      else if (response.status===404) setNotice('Lampiran atau akses tidak ditemukan.')
      else if (response.status===403) setNotice('Permintaan ditolak karena asal halaman tidak sesuai.')
      else setNotice('Legal hold belum dapat diubah. Perbarui daftar untuk memeriksa status.')
      refresh()
    } catch {
      setNotice('Perubahan belum terkonfirmasi. Perbarui lampiran untuk memeriksa.')
    } finally {setBusy(false)}
  }

  async function reseal(file:PassiveArchiveView['entries'][number]) {
    setConfirmReseal(undefined)
    setPreviewId(undefined) // a recovered copy is opened only by an explicit click
    setBusy(true)
    setNotice('')
    try {
      const response=await fetch(endpoint+'/'+file.id+'/reseal'+search,{method:'POST'})
      const body=response.ok?passiveArchiveResealResponse.safeParse(await response.json().catch(()=>null)):null
      if (body?.success) setNotice(body.data.status==='resealed'
        ?'Salinan tersegel dipasang ulang dari karantina yang terverifikasi. Salinan lama tetap disimpan sebagai bukti.'
        :'Salinan tersegel masih sehat; tidak ada yang diubah.')
      else if (response.status===409) setNotice('Salinan karantina tidak dapat diverifikasi. Pemulihan dibatalkan; unggah ulang berkas asli.')
      else if (response.status===404) setNotice('Lampiran atau akses tidak ditemukan.')
      else if (response.status===403) setNotice('Permintaan ditolak karena asal halaman tidak sesuai.')
      else setNotice('Pemulihan belum dapat dijalankan. Tidak ada yang diubah; perbarui daftar untuk memeriksa status.')
      refresh()
    } catch {
      setNotice('Pemulihan belum terkonfirmasi. Perbarui lampiran untuk memeriksa.')
    } finally {setBusy(false)}
  }

  async function upload(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form=event.currentTarget
    const data=new FormData(form)
    const file=data.get('file')
    if (!(file instanceof File) || !file.size || file.size>passiveArchiveMaxBytes || !/\.txt$/i.test(file.name)) {
      setNotice('Pilih file .txt UTF-8 maksimal 64 KiB.')
      return
    }
    setBusy(true)
    setNotice('')
    data.set('id',id)
    let finished=true
    try {
      const response=await fetch(endpoint+search,{method:'POST',body:data})
      if (response.status===201 || response.status===200 || response.status===422) {
        const body=passiveArchiveUploadResponse.safeParse(await response.json().catch(()=>null))
        if (!body.success) setNotice('Hasil unggahan belum dapat dibaca. Perbarui lampiran untuk memeriksa.')
        else if (body.data.status==='blocked') setNotice('Ditolak: '+(body.data.reason?reasonLabel[body.data.reason]:'file tidak memenuhi kebijakan')+'. File tidak dapat dibuka.')
        else if (body.data.status==='replayed') setNotice('Lampiran yang sama sudah tersimpan.')
        else {setNotice('Lampiran tersegel dan siap dipratinjau.');form.reset()}
      }
      else if (response.status===409) setNotice('Unggahan bentrok dengan lampiran yang sudah ada. Pilih ulang file lalu coba lagi.')
      else if (response.status===429) setNotice('Terlalu banyak unggahan untuk versi ini. Coba lagi nanti.')
      else if (response.status===404) setNotice('Dokumen, versi, atau akses tidak ditemukan.')
      else if (response.status===400 || response.status===413 || response.status===415) setNotice('File tidak memenuhi batas: teks UTF-8 maksimal 64 KiB.')
      else setNotice('Penyimpanan privat belum tersedia. Lampiran tidak dibuka; perbarui daftar untuk memeriksa status.')
      refresh()
    } catch {
      finished=false
      setNotice('Penyimpanan belum terkonfirmasi. Perbarui lampiran untuk memeriksa.')
    } finally {
      // A retry after an uncertain network failure reuses the same id; every definite answer consumes it.
      if (finished) setId(crypto.randomUUID())
      setBusy(false)
    }
  }

  return <div className="desk-file-evidence-body">
    <button type="button" disabled={busy||loading} onClick={refresh}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Perbarui lampiran arsip</span></button>
    <p className="register-meta">Hanya teks UTF-8 hingga 64 KiB. File ditahan di karantina sampai tersegel; gateway ini bukan antivirus.</p>
    {notice && <p role="status">{notice}</p>}
    {loading && <p role="status">Memuat lampiran…</p>}
    <p className="register-meta">{page.entries.length} lampiran untuk versi ini</p>
    {page.entries.length>0 && <ul>{page.entries.map((file)=><li key={file.id} className="desk-file-entry">
      <strong>{file.name}</strong>{' · '}{Math.max(1,Math.ceil(file.size/1024))} KiB{' · '}<span data-status={file.status}>{statusLabel[file.status]}</span>
      {file.reason && <>{' · '}{reasonLabel[file.reason]}</>}
      <span className="register-meta"> Diterima {formatWib(file.createdAt)}{file.checkedAt?' · Diperiksa '+formatWib(file.checkedAt):''}</span>
      {file.status==='quarantined' && <p className="register-meta">Belum dapat dibuka sampai pemeriksaan selesai.</p>}
      {(file.status==='blocked' || file.status==='failed') && <p className="register-meta">Salinan ini tidak dapat dibuka. Unggah ulang setelah penyebabnya diperiksa.</p>}
      {file.legalHold && <p className="register-meta" data-legal-hold="true">Legal hold aktif: salinan ini tidak boleh menjadi kandidat pembersihan.</p>}
      {file.legalHold!==undefined && <div className="desk-file-actions">
        <button type="button" aria-pressed={file.legalHold} disabled={busy} onClick={()=>void setHold(file)}>
          {file.legalHold?'Lepas legal hold ':'Pasang legal hold '}{file.name}</button>
        {file.status==='failed' && (file.reason==='integrity' || file.reason==='storage') && (confirmReseal===file.id
          ? <>
            <span className="register-meta">Salinan tersegel baru dibuat dari karantina yang diverifikasi; salinan lama tidak dihapus.</span>
            <button type="button" disabled={busy} onClick={()=>void reseal(file)}>Ya, pasang ulang {file.name}</button>
            <button type="button" disabled={busy} onClick={()=>setConfirmReseal(undefined)}>Batal</button>
          </>
          : <button type="button" disabled={busy} onClick={()=>setConfirmReseal(file.id)}>Pasang ulang salinan tersegel {file.name}</button>)}
      </div>}
      {file.status==='sealed' && <div className="desk-file-actions">
        <button type="button" aria-pressed={previewId===file.id} disabled={busy} onClick={()=>setPreviewId(previewId===file.id?undefined:file.id)}>Pratinjau {file.name}</button>
        <a href={endpoint+'/'+file.id+'/download'+search} download rel="noopener">Unduh {file.name}</a>
      </div>}
    </li>)}</ul>}
    {shown && <section className="desk-file-preview" aria-label={'Pratinjau '+shown.name}>
      <p className="register-meta">Pratinjau pasif dari salinan tersegel. Jika kosong atau berisi galat, perbarui daftar; akses atau status mungkin berubah.</p>
      <iframe key={shown.id} title={'Pratinjau '+shown.name} src={endpoint+'/'+shown.id+'/preview'+search} sandbox="" referrerPolicy="no-referrer" />
      <button type="button" onClick={()=>setPreviewId(undefined)}>Tutup pratinjau</button>
    </section>}
    {page.canUpload && <form className="native-register-form" onSubmit={upload}>
      <label>File lampiran arsip (teks UTF-8, maks. 64 KiB)<input name="file" type="file" accept=".txt,text/plain"
        onChange={()=>setId(crypto.randomUUID())} disabled={busy} required /></label>
      <button type="submit" disabled={busy}>Unggah lampiran arsip</button>
    </form>}
  </div>
}
