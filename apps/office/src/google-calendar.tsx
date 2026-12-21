import {
  GOOGLE_COMPLETE_PATH, googleCalendarList, googleCalendarPath, googleCalendarStatus, workspaceId,
} from '@ayn/contracts'
import { useEffect, useState } from 'react'
import { GoogleImport } from './google-import'
import { takeGoogleReturn } from './google-return'

type CalendarPage = ReturnType<typeof googleCalendarList.parse>
type Status = ReturnType<typeof googleCalendarStatus.parse>

const json = { 'Content-Type': 'application/json' }

async function failure(response: Response) {
  const body: { error?: { code?: string } } = await response.json().catch(() => ({}))
  if (body.error?.code === 'google_reauth') return 'Izin Google sudah berakhir. Putuskan koneksi, lalu hubungkan kembali.'
  if (response.status === 401) return 'Masuk kembali untuk melanjutkan.'
  if (response.status === 403) return 'Gunakan akun Google yang terverifikasi dengan email sesi AYN Office dan setujui akses kalender.'
  if (response.status === 400) return 'Permintaan Google Calendar tidak berlaku. Mulai ulang koneksi.'
  if (response.status === 409) return 'Koneksi sudah ada atau sedang diproses. Periksa status dan coba lagi.'
  return 'Google Calendar belum dapat diproses. Coba lagi.'
}

export function GoogleCalendarPanel({ workspace, mandateId, onConnected, onImported }: {
  workspace: string
  mandateId?: string
  onConnected: (workspace: string) => void
  onImported: () => void
}) {
  const [returnMessage, setReturnMessage] = useState('')
  const [revision, setRevision] = useState(0)
  const [completing, setCompleting] = useState(false)

  useEffect(() => {
    const callback = takeGoogleReturn()
    if (!callback) return
    if (callback.denied) {
      setReturnMessage('Izin Google tidak diberikan.')
      return
    }

    setCompleting(true)
    void (async () => {
      try {
        const response = await fetch(GOOGLE_COMPLETE_PATH, {
          method: 'POST', headers: json, body: JSON.stringify(callback.data),
        })
        if (!response.ok) {
          setReturnMessage(await failure(response))
          return
        }
        const result: { workspaceId?: unknown } = await response.json()
        const selected = workspaceId.parse(result.workspaceId)
        onConnected(selected)
        setRevision((previous) => previous + 1)
        setReturnMessage('Akun Google terhubung. Pilih kalender tujuan.')
      } catch {
        setReturnMessage('Koneksi belum berhasil. Mulai kembali dari Google Calendar.')
      } finally {
        setCompleting(false)
      }
    })()
  }, [onConnected])

  return (
    <section className="google-calendar desk-planning-google" aria-labelledby="google-calendar-title">
      <h3 id="google-calendar-title">Google Calendar</h3>
      {completing && <p aria-live="polite">Memeriksa izin Google…</p>}
      {returnMessage && <p aria-live="polite">{returnMessage}</p>}
      {!completing && <Connection key={`${workspace}/${revision}`} workspace={workspace} mandateId={mandateId} onImported={onImported} />}
    </section>
  )
}

function Connection({ workspace, mandateId, onImported }: { workspace: string; mandateId?: string; onImported: () => void }) {
  const endpoint = googleCalendarPath(workspace)
  const [status, setStatus] = useState<Status>()
  const [revision, setRevision] = useState(0)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [page, setPage] = useState<CalendarPage>()
  const [choice, setChoice] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      try {
        const response = await fetch(endpoint, { cache: 'no-store', signal: controller.signal })
        if (!response.ok) {
          setMessage(await failure(response))
          return
        }
        setStatus(googleCalendarStatus.parse(await response.json()))
      } catch {
        if (!controller.signal.aborted) setMessage('Status Google Calendar belum tersedia.')
      }
    })()
    return () => controller.abort()
  }, [endpoint, revision])

  async function perform(operation: () => Promise<void>) {
    setBusy(true)
    setMessage('')
    try {
      await operation()
    } catch {
      setMessage('Permintaan Google Calendar belum berhasil. Coba lagi.')
    } finally {
      setBusy(false)
    }
  }

  function connect() {
    return perform(async () => {
      const response = await fetch(`${endpoint}/start`, { method: 'POST' })
      if (!response.ok) {
        setMessage(await failure(response))
        return
      }
      const data: { url: string } = await response.json()
      const url = new URL(data.url)
      if (url.origin !== 'https://accounts.google.com' || url.pathname !== '/o/oauth2/v2/auth') {
        throw new Error('Unexpected Google authorization URL')
      }
      location.assign(url.href)
    })
  }

  function load(after?: string) {
    return perform(async () => {
      const query = after ? `?${new URLSearchParams({ after })}` : ''
      const response = await fetch(`${endpoint}/calendars${query}`, { cache: 'no-store' })
      if (!response.ok) {
        setMessage(await failure(response))
        return
      }
      const result = googleCalendarList.parse(await response.json())
      setPage((previous) => ({
        next: result.next,
        calendars: after ? [...(previous?.calendars ?? []), ...result.calendars] : result.calendars,
      }))
    })
  }

  function select() {
    return perform(async () => {
      const response = await fetch(`${endpoint}/calendar`, {
        method: 'PUT', headers: json, body: JSON.stringify({ id: choice }),
      })
      if (!response.ok) {
        setMessage(await failure(response))
        return
      }
      setPage(undefined)
      setChoice('')
      setRevision((previous) => previous + 1)
      setMessage('Kalender tujuan tersimpan.')
    })
  }

  function disconnect() {
    if (!window.confirm('Cabut izin Google Calendar untuk AYN Office?')) return
    return perform(async () => {
      const response = await fetch(endpoint, { method: 'DELETE' })
      setPage(undefined)
      setChoice('')
      setRevision((previous) => previous + 1)
      setMessage(response.ok ? 'Koneksi Google diputus.' : 'Pencabutan belum selesai. Coba lagi.')
    })
  }

  return (
    <>
      {!status && !message && <p aria-live="polite">Memuat status koneksi…</p>}
      {status?.status === 'unavailable' && <p>Koneksi Google belum dikonfigurasi.</p>}
      {status?.status === 'connected_elsewhere' && <p>Akun ini terhubung di ruang kerja lain.</p>}
      {status?.status === 'disconnected' && <button type="button" disabled={busy} onClick={connect}>Hubungkan Google Calendar</button>}
      {status?.status === 'revoking' && (
        <button type="button" disabled={busy} onClick={disconnect}>Ulangi pencabutan akses Google</button>
      )}
      {status?.status === 'connected' && (
        <>
          <p>{status.email}</p>
          <p>{status.calendar ? `Kalender tujuan: ${status.calendar.name}` : 'Pilih kalender Google milik Anda.'}</p>
          <div className="agenda-actions">
            <button type="button" disabled={busy} onClick={() => load()}>Pilih kalender</button>
            <button type="button" disabled={busy} onClick={disconnect}>Putuskan Google Calendar</button>
          </div>
          {status.calendar && <GoogleImport key={JSON.stringify([endpoint, status.calendar.id])} endpoint={endpoint} mandateId={mandateId} onImported={onImported} />}
        </>
      )}
      {page && (
        <div className="agenda-actions">
          {page.calendars.length ? (
            <>
              <label>
                Kalender tujuan
                <select value={choice} disabled={busy} onChange={(event) => setChoice(event.target.value)}>
                  <option value="">Pilih kalender</option>
                  {page.calendars.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              <button type="button" disabled={busy || !choice} onClick={select}>Simpan kalender</button>
            </>
          ) : !page.next && <p>Tidak ada kalender milik akun ini.</p>}
          {page.next && <button type="button" disabled={busy} onClick={() => load(page.next ?? undefined)}>Muat lagi</button>}
        </div>
      )}
      {message && <p aria-live="polite">{message}</p>}
      {!status && message && (
        <button type="button" onClick={() => { setMessage(''); setRevision((previous) => previous + 1) }}>Periksa lagi</button>
      )}
    </>
  )
}
