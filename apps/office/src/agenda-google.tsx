import { googleSyncStatus } from '@ayn/contracts'
import type { GoogleSyncStatus } from '@ayn/contracts'
import { useState } from 'react'

const labels: Record<GoogleSyncStatus['state'], string> = {
  queued: 'Menunggu sinkronisasi',
  synced: 'Tersinkron',
  retry: 'Google sementara tidak tersedia',
  conflict: 'Perubahan di Google perlu diperiksa',
  paused: 'Sinkronisasi dijeda',
  cancelled: 'Pembatalan tersinkron',
  imported: 'Salinan dari Google Calendar',
  review: 'Sinkronisasi dijeda. Periksa perubahan di panel Google Calendar.',
}

export function AgendaGoogle({ endpoint, scheduled }: { endpoint: string; scheduled: boolean }) {
  const [status, setStatus] = useState<GoogleSyncStatus | null>()
  const [meet, setMeet] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function operation(action: 'read' | 'connect' | 'retry') {
    setMessage('')
    setBusy(true)
    try {
      const options = action === 'connect' ? {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ consent: true, meet }),
      } : action === 'retry' ? { method: 'POST' } : { cache: 'no-store' as const }
      const response = await fetch(action === 'retry' ? `${endpoint}/retry` : endpoint, options)
      if (!response.ok) {
        setMessage(response.status === 409
          ? 'Periksa koneksi dan pilihan kalender. Tautan yang sudah ada harus memakai kalender semula.'
          : 'Status Google Calendar belum tersedia. Coba lagi.')
        return
      }
      const payload: { sync: unknown } = await response.json()
      setStatus(payload.sync === null ? null : googleSyncStatus.parse(payload.sync))
    } catch {
      setMessage('Permintaan Google Calendar belum berhasil. Coba lagi.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <details className="agenda-google desk-planning-disclosure" onToggle={(event) => {
      if (event.currentTarget.open) void operation('read')
    }}>
      <summary>Google Calendar</summary>
      {busy && <p aria-live="polite">Memeriksa sinkronisasi…</p>}
      {message && <p aria-live="polite">{message}</p>}
      {status && (
        <>
          <p>{labels[status.state]}</p>
          {status.meet === 'pending' && <p>Google Meet sedang disiapkan.</p>}
          {status.meet === 'failed' && <p>Google tidak dapat membuat tautan Meet untuk agenda ini.</p>}
          {status.meetUrl && (
            <p><a href={status.meetUrl} target="_blank" rel="noopener noreferrer">Buka Google Meet</a></p>
          )}
          {status.canManage && (['queued', 'retry', 'conflict'].includes(status.state) || (status.state === 'synced' && status.meet === 'pending')) && (
            <button type="button" disabled={busy} onClick={() => operation('retry')}>Sinkronkan ulang</button>
          )}
          {status.canManage && status.state === 'paused' && (
            <button type="button" disabled={busy} onClick={() => operation('connect')}>Lanjutkan dengan kalender semula</button>
          )}
        </>
      )}
      {status === null && scheduled && (
        <>
          <p>Kirim judul, waktu mulai, dan waktu selesai ke kalender Google yang dipilih.</p>
          <label><input type="checkbox" checked={meet} onChange={(event) => setMeet(event.target.checked)} /> Tambahkan Google Meet</label>
          <button type="button" disabled={busy} onClick={() => operation('connect')}>Kirim ke Google</button>
        </>
      )}
      {status === null && !scheduled && <p>Agenda ini tidak tertaut.</p>}
      {status === undefined && message && (
        <button type="button" disabled={busy} onClick={() => operation('read')}>Periksa lagi</button>
      )}
    </details>
  )
}
