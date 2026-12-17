import { googleImportPage, googlePullResult } from '@ayn/contracts'
import type { GoogleImportCandidate } from '@ayn/contracts'
import { useState } from 'react'

type ImportPage = ReturnType<typeof googleImportPage.parse>
const displayTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export function GoogleImport({ endpoint, onImported }: { endpoint: string; onImported: () => void }) {
  const [page, setPage] = useState<ImportPage>()
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const base = `${endpoint}/changes`

  async function load(cursor?: NonNullable<ImportPage['next']>) {
    const suffix = cursor ? `?${new URLSearchParams({ afterStart: cursor.start, afterId: cursor.id })}` : ''
    const response = await fetch(base + suffix, { cache: 'no-store' })
    if (!response.ok) throw new Error('Import previews unavailable')
    const incoming = googleImportPage.parse(await response.json())
    setPage((previous) => ({
      ...incoming,
      entries: cursor ? [...(previous?.entries ?? []), ...incoming.entries] : incoming.entries,
    }))
  }

  async function perform(job: () => Promise<void>) {
    setBusy(true)
    setFeedback('')
    try {
      await job()
    } catch {
      setFeedback('Pratinjau kalender belum dapat dimuat. Coba lagi.')
    } finally {
      setBusy(false)
    }
  }

  function pull() {
    return perform(async () => {
      const response = await fetch(`${base}/pull`, { method: 'POST' })
      if (response.status === 429) {
        const seconds = Number(response.headers.get('Retry-After'))
        setFeedback(`Tunggu ${seconds > 0 ? seconds : 60} detik sebelum memeriksa Google lagi.`)
        return
      }
      if (response.status === 409) {
        setFeedback('Izin Google perlu diperbarui. Putuskan koneksi, lalu hubungkan kembali.')
        return
      }
      if (!response.ok) throw new Error('Failed to pull changes')
      const { status } = googlePullResult.parse(await response.json())
      await load()
      if (status === 'reset') setFeedback('Cursor Google kedaluwarsa. Mulai pemindaian ulang setelah beberapa detik.')
      if (status === 'current') setFeedback('Perubahan selesai diperiksa.')
    })
  }

  function importEvent(event: GoogleImportCandidate) {
    if (!window.confirm(`Tambahkan judul dan waktu “${event.title}” ke agenda bersama ruang kerja ini?`)) return
    return perform(async () => {
      const response = await fetch(`${base}/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: event.id, etag: event.etag, consent: true }),
      })
      if (response.status === 409) {
        await load()
        setFeedback('Pratinjau agenda sudah berubah. Periksa kembali sebelum mengimpor.')
        return
      }
      if (!response.ok) throw new Error('Import failed')
      onImported()
      setPage((previous) => previous && {
        ...previous, entries: previous.entries.filter((entry) => entry.id !== event.id),
      })
      setFeedback('Salinan ditambahkan ke agenda bersama.')
    })
  }

  return (
    <details className="agenda-google" onToggle={(event) => {
      if (event.currentTarget.open && !page && !busy) void perform(() => load())
    }}>
      <summary>Impor agenda dari Google</summary>
      <div className="agenda-actions">
        <button type="button" disabled={busy} onClick={pull}>
          {page?.moreFromGoogle ? 'Ambil halaman Google berikutnya' : 'Periksa perubahan di Google'}
        </button>
      </div>
      {page && !page.entries.length && <p>Belum ada agenda untuk ditinjau.</p>}
      {page?.entries.map((entry) => (
        <article key={entry.id} className="agenda-item" aria-label={entry.title}>
          <div>
            <h4>{entry.title}</h4>
            <p>{displayTime.formatRange(new Date(entry.startsAt), new Date(entry.endsAt))}</p>
          </div>
          <button type="button" disabled={busy} onClick={() => importEvent(entry)}>Impor ke agenda bersama</button>
        </article>
      ))}
      {page?.next && (
        <button type="button" disabled={busy} onClick={() => perform(() => load(page.next ?? undefined))}>
          Muat pratinjau berikutnya
        </button>
      )}
      {busy && <p aria-live="polite">Memeriksa agenda…</p>}
      {feedback && <p aria-live="polite">{feedback}</p>}
    </details>
  )
}
