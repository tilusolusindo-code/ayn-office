import {OfficeIcon} from './office-icon'
import { archiveAttachmentLimit, archiveAttachmentMaxBytes, archiveAttachmentPage } from '@ayn/contracts'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useOfficePage } from './office-page'

export function ArchiveAttachments({endpoint,version}:{endpoint:string;version:number}) {
  const [open,setOpen] = useState(false)
  return <section className="desk-file-evidence" aria-label="Lampiran arsip">
    <div><p className="desk-label">Arsip dokumen</p><h4>Lampiran versi {version}</h4></div>
    <button type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Tutup lampiran arsip':'Buka lampiran arsip'}</button>
    {open && <AttachmentList key={version} endpoint={endpoint+'/attachments'} version={version} />}
  </section>
}

function AttachmentList({endpoint,version}:{endpoint:string;version:number}) {
  const search = '?version='+version
  const {page,loading,error,refresh} = useOfficePage(endpoint+search,archiveAttachmentPage)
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
