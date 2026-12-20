import {OfficeIcon} from './office-icon'
import { teamCommentCreate, teamCommentsPage } from '@ayn/contracts'
import type { TeamCommentsPage } from '@ayn/contracts'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { roleNames } from './access-labels'

const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export function TaskComments({ taskPath, taskTitle, assignmentGeneration }: { taskPath: string; taskTitle: string; assignmentGeneration: number }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="mt-3 border-t border-office-line pt-3 desk-task-section" aria-label={'Komentar ' + taskTitle}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Tutup komentar' : 'Buka komentar'}
      </button>
      {open && <CommentThread endpoint={taskPath + '/comments'} assignmentGeneration={assignmentGeneration} />}
    </section>
  )
}

function CommentThread({ endpoint, assignmentGeneration }: { endpoint: string; assignmentGeneration: number }) {
  const [page, setPage] = useState<TeamCommentsPage>()
  const [cursor, setCursor] = useState<TeamCommentsPage['next']>(null)
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [body, setBody] = useState('')
  const [draftId, setDraftId] = useState(() => crypto.randomUUID())
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const query = cursor ? '?' + new URLSearchParams({ beforeAt: cursor.at, beforeId: cursor.id }) : ''
    void (async () => {
      try {
        const response = await fetch(endpoint + query, { cache: 'no-store', signal: controller.signal })
        if (!response.ok) throw new Error('Comment thread unavailable')
        const result = teamCommentsPage.parse(await response.json())
        if (!controller.signal.aborted) setPage(result)
      } catch {
        if (!controller.signal.aborted) {
          setPage(undefined)
          setError('Komentar belum dapat dimuat. Periksa akses tugas.')
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })()
    return () => controller.abort()
  }, [endpoint, cursor, revision])

  function reload(next: TeamCommentsPage['next'] = null) {
    setLoading(true)
    setCursor(next)
    setRevision((value) => value + 1)
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (loading || saving || !page?.canComment || page.assignmentGeneration !== assignmentGeneration) return
    const parsed = teamCommentCreate.safeParse({ id: draftId, body, assignmentGeneration })
    if (!parsed.success) {
      setError('Isi komentar dengan 1–2000 karakter.')
      return
    }
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(parsed.data),
      })
      if (response.ok) {
        setBody('')
        setDraftId(crypto.randomUUID())
        setMessage('Komentar tersimpan.')
        reload()
      } else if (response.status === 404 || response.status === 409) {
        setError('Tugas atau akses sudah berubah. Periksa komentar terbaru sebelum mencoba lagi.')
        setDraftId(crypto.randomUUID())
        reload()
      } else setError('Komentar belum dapat disimpan.')
    } catch {
      setError('Penyimpanan belum dapat dikonfirmasi. Periksa daftar dan ulangi komentar yang sama jika diperlukan.')
      reload()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mt-3">
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <button type="button" disabled={loading || saving} onClick={() => { setError(''); reload() }}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Perbarui komentar</span></button>
      {loading && <p role="status">Memuat komentar…</p>}
      {!loading && page && (
        <>
          {page.entries.length > 0 ? (
            <ul className="mt-3 grid gap-3">
              {page.entries.map((comment) => (
                <li key={comment.id} className="min-w-0 border-b border-office-line pb-2">
                  <h5 className="text-sm font-semibold break-words">{comment.authorEmail} · {roleNames[comment.authorRole]}</h5>
                  <p><time dateTime={comment.createdAt}>{dateTime.format(new Date(comment.createdAt))}</time></p>
                  <p className="agenda-notes break-words">{comment.body}</p>
                </li>
              ))}
            </ul>
          ) : <p>Belum ada komentar pada tugas ini.</p>}
          {page.next && <button type="button" disabled={saving} onClick={() => reload(page.next)}>Komentar sebelumnya</button>}
          {page.assignmentGeneration !== assignmentGeneration ? (
            <p role="alert">Penugasan telah berubah. Perbarui daftar tugas sebelum menulis komentar.</p>
          ) : page.canComment ? (
            <form className="mt-3 grid gap-2" onSubmit={send}>
              <label>Tulis komentar
                <textarea value={body} onChange={(event) => setBody(event.target.value)} rows={3} maxLength={2000} required disabled={saving} />
              </label>
              <button type="submit" className="agenda-primary" disabled={saving}>Kirim komentar</button>
            </form>
          ) : <p>Riwayat komentar hanya dapat dibaca.</p>}
        </>
      )}
    </div>
  )
}
