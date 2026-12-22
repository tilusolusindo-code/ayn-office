import {OfficeIcon} from './office-icon'
import { teamAttachmentMaxBytes, teamAttachmentMaxFiles, teamAttachmentsPage } from '@ayn/contracts'
import type { TeamAttachmentsPage } from '@ayn/contracts'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'

export function TaskAttachments({ taskPath, taskTitle, assignmentGeneration }: { taskPath: string; taskTitle: string; assignmentGeneration: number }) {
  const [open, setOpen] = useState(false)
  return <section className="mt-3 border-t border-office-line pt-3 desk-task-section" aria-label={'Lampiran ' + taskTitle}>
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Tutup lampiran' : 'Buka lampiran'}</button>
    {open && <AttachmentList endpoint={taskPath + '/attachments'} assignmentGeneration={assignmentGeneration} />}
  </section>
}

function AttachmentList({ endpoint, assignmentGeneration }: { endpoint: string; assignmentGeneration: number }) {
  const [page, setPage] = useState<TeamAttachmentsPage>()
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [file, setFile] = useState<File>()
  const [id, setId] = useState(() => crypto.randomUUID())
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const picker = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      try {
        const response = await fetch(endpoint, { cache: 'no-store', signal: controller.signal })
        if (!response.ok) throw new Error('Attachment list unavailable')
        const result = teamAttachmentsPage.parse(await response.json())
        if (!controller.signal.aborted) setPage(result)
      } catch {
        if (!controller.signal.aborted) {
          setPage(undefined)
          setError('Lampiran tidak dapat dimuat. Periksa akses tugas.')
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })()
    return () => controller.abort()
  }, [endpoint, revision])

  function refresh() { setLoading(true); setRevision((value) => value + 1) }
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || loading || !file || !page?.canUpload || page.assignmentGeneration !== assignmentGeneration) return
    if (file.size === 0 || file.size > teamAttachmentMaxBytes) {
      setError('Ukuran lampiran harus 1 byte hingga 5 MiB.')
      return
    }
    setBusy(true)
    setError('')
    setMessage('')
    const data = new FormData()
    data.set('id', id)
    data.set('assignmentGeneration', String(assignmentGeneration))
    data.set('file', file)
    try {
      const response = await fetch(endpoint, { method: 'POST', body: data })
      if (response.ok) {
        setMessage('Lampiran tersimpan.')
        setFile(undefined)
        setId(crypto.randomUUID())
        if (picker.current) picker.current.value = ''
      } else {
        setError(response.status === 404 || response.status === 409
          ? 'Akses, penugasan, atau batas lampiran berubah. Periksa daftar terbaru.'
          : response.status === 400 || response.status === 413 || response.status === 415
            ? 'File tidak valid. Gunakan PDF, PNG, JPEG, atau TXT maksimal 5 MiB.'
            : 'Penyimpanan belum dapat dikonfirmasi. Periksa daftar dan ulangi file yang sama jika diperlukan.')
      }
      refresh()
    } catch {
      setError('Penyimpanan belum dapat dikonfirmasi. Periksa daftar dan ulangi file yang sama jika diperlukan.')
      refresh()
    } finally { setBusy(false) }
  }

  return <div className="mt-3 grid gap-2">
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <button type="button" disabled={loading || busy} onClick={() => { setError(''); refresh() }}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Perbarui lampiran</span></button>
    {loading && <p role="status">Memuat lampiran…</p>}
    {!loading && page && (page.assignmentGeneration !== assignmentGeneration
      ? <p role="alert">Penugasan telah berubah. Perbarui daftar tugas.</p>
      : <>
        <p>{page.entries.length}/{teamAttachmentMaxFiles} lampiran</p>
        <ul className="grid gap-2">
          {page.entries.map((item) => <li key={item.id} className="min-w-0 border-b border-office-line pb-2">
            <a className="break-all underline" download={item.name} href={endpoint + '/' + item.id + '/download?generation=' + assignmentGeneration}>{item.name}</a>
            <p>{Math.ceil(item.size / 1024)} KiB · {item.authorEmail}</p>
          </li>)}
        </ul>
        {page.canUpload ? <form className="grid gap-2" onSubmit={upload}>
          <label>File lampiran (PDF, PNG, JPEG, TXT; maks. 5 MiB)
            <input ref={picker} type="file" accept=".pdf,.png,.jpg,.jpeg,.txt" required disabled={busy}
              onChange={(event) => { setFile(event.target.files?.[0]); setId(crypto.randomUUID()); setMessage(''); setError('') }} />
          </label>
          <button type="submit" className="agenda-primary" disabled={busy || !file}>Unggah lampiran</button>
        </form> : <p>Unggahan tidak tersedia. Lampiran yang sudah ada tetap tercatat.</p>}
      </>)}
  </div>
}
