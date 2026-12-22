import { ACCESS_NOTIFICATIONS_PATH, accessNotificationRead, accessNotificationsPage } from '@ayn/contracts'
import type { AccessNotificationsPage } from '@ayn/contracts'
import { useEffect, useState } from 'react'
import { DeskMark,DeskPageHeader,DeskState } from './desk-system'
import { OfficeIcon } from './office-icon'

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
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' })

export function AccessNotifications({active}:{active:boolean}) {
  return <section className="agenda-panel office-module desk-page desk-inbox" aria-labelledby="access-notifications-title">
    <DeskPageHeader id="access-notifications-title" title="Notifikasi" kicker="Kotak masuk" icon="bell"/>
    {active&&<AccessNotificationList />}
  </section>
}

function AccessNotificationList() {
  const [page, setPage] = useState<AccessNotificationsPage>()
  const [cursor, setCursor] = useState<AccessNotificationsPage['next']>(null)
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState<string>()
  const [message, setMessage] = useState('')
  const [error,setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const timeout=window.setTimeout(()=>controller.abort('timeout'),12_000)
    const query = cursor ? '?' + new URLSearchParams({ beforeAt: cursor.at, beforeId: cursor.id }) : ''
    void (async () => {
      try {
        const response = await fetch(ACCESS_NOTIFICATIONS_PATH + query, { cache: 'no-store', signal: controller.signal })
        if (!response.ok) throw new Error('Notification inbox unavailable')
        const result = accessNotificationsPage.parse(await response.json())
        if (!controller.signal.aborted) setPage(result)
      } catch {
        if (!controller.signal.aborted||controller.signal.reason==='timeout') {
          setPage(undefined)
          setError('Periksa sesi Anda, lalu coba lagi.')
        }
      } finally {
        window.clearTimeout(timeout)
        if (!controller.signal.aborted||controller.signal.reason==='timeout') setLoading(false)
      }
    })()
    return ()=>{window.clearTimeout(timeout);controller.abort()}
  }, [attempt, cursor])

  function load(next: AccessNotificationsPage['next'] = null) {
    setCursor(next)
    setAttempt((current) => current + 1)
    setMessage('')
    setLoading(true)
    setError('')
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

  const [filter,setFilter]=useState<'all'|'unread'>('all')
  const unread=page?.entries.filter(entry=>!entry.readAt).length
  const visible=page?.entries.filter(entry=>filter==='all'||!entry.readAt)
  return <>
    <div className="premium-inbox-toolbar">
      <div className="premium-segments" role="group" aria-label="Tampilan kotak masuk"><button type="button" aria-pressed={filter==='all'} onClick={()=>setFilter('all')}>Semua</button>
      <button type="button" aria-pressed={filter==='unread'} onClick={()=>setFilter('unread')}>Belum dibaca{!loading&&unread!==undefined&&' · '+unread}</button></div>
      <button type="button" className="premium-icon-button" aria-label="Perbarui notifikasi" disabled={loading||Boolean(saving)} onClick={()=>load()}><OfficeIcon name="refresh"/></button>
    </div>
    {message&&<p className="agenda-caption" role="status">{message}</p>}
    {error&&<DeskState kind="error" title="Notifikasi belum dapat dimuat" detail={error} action="Coba lagi" onAction={()=>load(cursor)}/>}
    {loading&&<DeskState kind="loading" title="Memuat notifikasi…"/>}
    {visible&&!loading&&(visible.length?<ul className="premium-inbox-list">
      {visible.map(({id,kind,scope,task,approval,createdAt,readAt})=><li className="desk-inbox-row" key={id} data-unread={!readAt}>
        <DeskMark name={approval?'approval':task?'task':'bell'} tone={readAt?'neutral':'accent'}/>
        <div>
          <header className="premium-inbox-meta">
            <h3>{notificationLabels[kind]}</h3>
            <time dateTime={createdAt}>{dateTime.format(new Date(createdAt))} WIB</time>
          </header>
          <span className="premium-read-label" data-read={Boolean(readAt)}>{readAt?'Dibaca':'Belum dibaca'}</span>
          {task&&<p>{task.title} · Tenggat <time dateTime={task.dueAt}>{dateTime.format(new Date(task.dueAt))} WIB</time></p>}
          {approval&&<p>{approval.title}</p>}
          {scope&&<p>{[scope.workspaceName,scope.eventName,scope.divisionName].filter(Boolean).join(' / ')}</p>}
        </div>
        <div className="desk-toolbar premium-inbox-actions">
          <a href={approval?'#approval-title':task?'#team-office-title':'#workspace-account'}>{approval?'Buka persetujuan':task?'Buka Team Office':'Buka akses ruang kerja'}<OfficeIcon name="arrow"/></a>
          {!readAt&&<button type="button" disabled={Boolean(saving)} onClick={()=>void markRead(id)}>Tandai dibaca</button>}
        </div>
      </li>)}
    </ul>:<DeskState kind="empty" title={filter==='unread'?'Tidak ada notifikasi belum dibaca di halaman ini':'Belum ada notifikasi'}/>)}
    {page?.next&&!loading&&<div className="desk-toolbar"><button type="button" disabled={Boolean(saving)} onClick={()=>load(page.next)}>Halaman notifikasi berikutnya</button></div>}
  </>
}
