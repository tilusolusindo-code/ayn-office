import { ACCESS_NOTIFICATIONS_PATH, accessNotificationRead, accessNotificationsPage } from '@ayn/contracts'
import type { AccessNotificationsPage } from '@ayn/contracts'
import { useEffect, useState } from 'react'

export const notificationLabels = {
  granted: 'Akses baru aktif',
  renewed: 'Mandat diperpanjang',
  handover: 'Serah terima diterima',
  revoked: 'Salah satu penugasan berakhir',
  task_assigned: 'Tugas baru',
  task_started: 'Tugas mulai dikerjakan',
  task_submitted: 'Tugas menunggu pemeriksaan',
  task_returned: 'Tugas dikembalikan',
  task_completed: 'Tugas disetujui',
  task_due_soon: 'Tenggat dalam 24 jam',
  task_overdue: 'Tugas melewati tenggat',
  task_commented: 'Komentar tugas baru',
  task_reassigned: 'Tugas dialihkan kepada Anda',
  approval_requested: 'Pengajuan administratif baru',
  approval_approved: 'Pengajuan disetujui',
  approval_rejected: 'Pengajuan ditolak',
  approval_withdrawn: 'Pengajuan ditarik',
}
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export function AccessNotifications() {
  const [open, setOpen] = useState(false)
  return (
    <section className="agenda-panel office-module" aria-labelledby="access-notifications-title">
      <div className="agenda-heading">
        <h2 id="access-notifications-title">Notifikasi akses, tugas dan persetujuan</h2>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Tutup notifikasi' : 'Lihat notifikasi'}
        </button>
      </div>
      {open && <AccessNotificationList />}
    </section>
  )
}

function AccessNotificationList() {
  const [page, setPage] = useState<AccessNotificationsPage>()
  const [cursor, setCursor] = useState<AccessNotificationsPage['next']>(null)
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState<string>()
  const [message, setMessage] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const query = cursor ? '?' + new URLSearchParams({ beforeAt: cursor.at, beforeId: cursor.id }) : ''
    void (async () => {
      try {
        const response = await fetch(ACCESS_NOTIFICATIONS_PATH + query, { cache: 'no-store', signal: controller.signal })
        if (!response.ok) throw new Error('Notification inbox unavailable')
        const result = accessNotificationsPage.parse(await response.json())
        if (!controller.signal.aborted) setPage(result)
      } catch {
        if (!controller.signal.aborted) {
          setPage(undefined)
          setMessage('Notifikasi belum dapat dimuat. Periksa sesi Anda dan coba lagi.')
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })()
    return () => controller.abort()
  }, [attempt, cursor])

  function load(next: AccessNotificationsPage['next'] = null) {
    setCursor(next)
    setAttempt((current) => current + 1)
    setMessage('')
    setLoading(true)
  }

  async function markRead(id: string) {
    setSaving(id)
    setMessage('')
    try {
      const response = await fetch(ACCESS_NOTIFICATIONS_PATH + '/' + encodeURIComponent(id) + '/read', { method: 'PATCH' })
      if (response.status === 401 || response.status === 404) {
        load()
        return
      }
      if (!response.ok) throw new Error('Cannot update notification')
      const { readAt } = accessNotificationRead.parse(await response.json())
      setPage((current) => current && ({
        ...current, entries: current.entries.map((entry) => entry.id === id ? { ...entry, readAt } : entry),
      }))
      setMessage('Notifikasi ditandai dibaca.')
    } catch {
      setMessage('Notifikasi belum dapat ditandai dibaca. Coba lagi.')
    } finally {
      setSaving(undefined)
    }
  }

  return (
    <>
      <div className="agenda-actions">
        <button type="button" disabled={loading || Boolean(saving)} onClick={() => load()}>Perbarui notifikasi</button>
        {page?.next && (
          <button type="button" disabled={loading || Boolean(saving)} onClick={() => load(page.next)}>Halaman notifikasi berikutnya</button>
        )}
      </div>
      {message && <p className="agenda-caption" role="status">{message}</p>}
      {loading && <p className="agenda-caption" role="status">Memuat notifikasi…</p>}
      {page && !loading && (page.entries.length ? (
        <ul className="agenda-list mt-3">
          {page.entries.map(({ id, kind, scope, task, approval, createdAt, readAt }) => (
            <li className="agenda-item" key={id}>
              <div>
                <h3>{notificationLabels[kind]}</h3>
                <p><time dateTime={createdAt}>{dateTime.format(new Date(createdAt))}</time> · {readAt ? 'Dibaca' : 'Belum dibaca'}</p>
                {task && <p>{task.title} · Tenggat <time dateTime={task.dueAt}>{dateTime.format(new Date(task.dueAt))}</time></p>}
                {approval && <p>{approval.title}</p>}
                {scope && <p>{[scope.workspaceName, scope.eventName, scope.divisionName].filter(Boolean).join(' / ')}</p>}
              </div>
              <div className="agenda-actions">
                <a className="min-h-10 content-center text-sm font-semibold text-office-accent underline" href={approval ? '#approval-title' : task ? '#team-office-title' : '#workspace-account'}>{approval ? 'Buka persetujuan' : task ? 'Buka Team Office' : 'Buka akses ruang kerja'}</a>
                {!readAt && <button type="button" disabled={Boolean(saving)} onClick={() => void markRead(id)}>Tandai dibaca</button>}
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="agenda-caption">Belum ada notifikasi.</p>)}
    </>
  )
}
