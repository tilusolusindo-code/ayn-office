import { googleImportPage, googlePullResult } from '@ayn/contracts'
import type { GoogleAgendaReview, GoogleAllDayPreview, GoogleImportCandidate } from '@ayn/contracts'
import { lazy, Suspense, useState } from 'react'
import { formatWibRange } from './wib-display'

const dayLabel = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' })
function allDayLabel(startDate: string, endDateExclusive: string) {
  const start = new Date(startDate)
  const last = new Date(Date.parse(endDateExclusive) - 86_400_000)
  return start.getTime() === last.getTime() ? dayLabel.format(start) : dayLabel.formatRange(start, last)
}

type ImportPage = ReturnType<typeof googleImportPage.parse>

// Loopback rehearsal only: the dev server must opt in; promotable builds drop this branch and chunk.
const SeriesImport = import.meta.env.DEV && import.meta.env.VITE_AYN_TEST_GOOGLE_SERIES === '1'
  ? lazy(() => import('./google-series-import')) : null

export function GoogleImport({ endpoint, mandateId, onImported }: { endpoint: string; mandateId?: string; onImported: () => void }) {
  const [page, setPage] = useState<ImportPage>()
  const [includeAllDay, setIncludeAllDay] = useState(false)
  const [allDay, setAllDay] = useState<GoogleAllDayPreview[]>()
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const base = `${endpoint}/changes`

  async function load(cursor?: NonNullable<ImportPage['next']>, reviewCursor?: NonNullable<ImportPage['nextReview']>) {
    const query = new URLSearchParams({ reviewPage: '1' })
    if (cursor) {
      query.set('afterStart', cursor.start)
      query.set('afterId', cursor.id)
    }
    if (reviewCursor) {
      query.set('afterReviewStart', reviewCursor.start)
      query.set('afterReviewId', reviewCursor.id)
    }
    const response = await fetch(base + '?' + query, { cache: 'no-store' })
    if (response.status === 401 || response.status === 403 || response.status === 404) {
      setAllDay(undefined)
      setPage(undefined)
      setFeedback(response.status === 401
        ? 'Masuk kembali untuk melihat pratinjau agenda.'
        : 'Pratinjau tidak tersedia. Periksa akses ruang kerja dan kalender yang terhubung.')
      return false
    }
    if (!response.ok) throw new Error('Import previews unavailable')
    const incoming = googleImportPage.parse(await response.json())
    setPage((previous) => ({
      ...incoming,
      entries: reviewCursor && previous ? previous.entries
        : cursor ? [...new Map([...(previous?.entries ?? []), ...incoming.entries].map(item => [item.id, item])).values()] : incoming.entries,
      next: reviewCursor && previous ? previous.next : incoming.next,
      reviews: cursor && previous ? previous.reviews
        : reviewCursor ? [...new Map([...(previous?.reviews ?? []), ...incoming.reviews].map(item => [item.agendaId, item])).values()] : incoming.reviews,
      nextReview: cursor && previous ? previous.nextReview : incoming.nextReview,
    }))
    return true
  }

  async function refreshPreview() {
    setAllDay(undefined)
    await load()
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
      setAllDay(undefined)
      const response = await fetch(`${base}/pull${includeAllDay ? '?previewAllDay=yes' : ''}`, { method: 'POST', cache: 'no-store' })
      if ([401,403,404].includes(response.status)) {
        setPage(undefined)
        setFeedback('Pratinjau tidak tersedia. Periksa sesi dan akses kalender.')
        return
      }
      if (response.status === 400 && includeAllDay) {
        setFeedback('Pratinjau seharian memerlukan kalender pengujian yang dikunci.')
        return
      }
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
      const { status, allDayPreview } = googlePullResult.parse(await response.json())
      if (!await load()) return
      if (includeAllDay && status !== 'reset') {
        if (allDayPreview) setAllDay(allDayPreview)
        else { setFeedback('Pratinjau seharian hanya tersedia dari kalender pengujian yang dikunci.'); return }
      }
      if (status === 'reset') setFeedback('Cursor Google kedaluwarsa. Mulai pemindaian ulang setelah beberapa detik.')
      if (status === 'current') setFeedback('Perubahan selesai diperiksa.')
    })
  }

  function importEvent(event: GoogleImportCandidate) {
    if (!window.confirm(`Tambahkan judul dan waktu “${event.title}” (${formatWibRange(event.startsAt, event.endsAt)}) ke agenda bersama ruang kerja ini?`)) return
    return perform(async () => {
      const response = await fetch(`${base}/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: event.id, etag: event.etag, consent: true }),
      })
      if (response.status === 409) {
        if (!await load()) return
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

  function reconcile(review: GoogleAgendaReview, choice: 'google' | 'local') {
    const prompt = choice === 'local' ? 'Pertahankan agenda AYN tanpa mengubah kalender Google?'
      : review.google ? `Terapkan “${review.google.title}” (${formatWibRange(review.google.startsAt, review.google.endsAt)}) ke agenda bersama?`
        : 'Terapkan pembatalan dari Google ke agenda bersama?'
    if (!window.confirm(prompt)) return
    return perform(async () => {
      const response = await fetch(`${base}/reconcile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agendaId: review.agendaId, revision: review.revision, localVersion: review.localVersion, choice,
        }),
      })
      if (response.status === 409) {
        if (!await load()) return
        setFeedback('Agenda sudah berubah atau sinkronisasi masih berjalan. Tinjau ulang sebelum mengonfirmasi.')
        return
      }
      if (!response.ok) throw new Error('Reconciliation failed')
      if (choice === 'google') onImported()
      setPage((previous) => previous && {
        ...previous, reviews: previous.reviews.filter((item) => item.agendaId !== review.agendaId),
      })
      setFeedback(choice === 'google' ? 'Perubahan Google diterapkan.' : 'Versi AYN dipertahankan.')
    })
  }

  return (
    <details className="agenda-google desk-planning-disclosure" onToggle={(event) => {
      if (!event.currentTarget.open) { setAllDay(undefined); setIncludeAllDay(false) }
      if (event.currentTarget.open && !page && !busy) void perform(refreshPreview)
    }}>
      <summary>Impor agenda dari Google</summary>
      <div className="agenda-actions">
        <button type="button" disabled={busy} onClick={() => perform(refreshPreview)}>Muat ulang pratinjau AYN</button>
        <button type="button" disabled={busy} onClick={pull}>
          {page?.moreFromGoogle ? 'Ambil halaman Google berikutnya' : 'Periksa perubahan di Google'}
        </button>
      </div>
      <label className="agenda-caption">
        <input type="checkbox" checked={includeAllDay} disabled={busy}
          onChange={(event) => { setIncludeAllDay(event.currentTarget.checked); setAllDay(undefined) }}/>
        Sertakan pratinjau acara seharian dari Google
      </label>
      {includeAllDay && allDay && <section aria-label="Pratinjau acara seharian">
        <h4>Acara seharian dari Google</h4>
        <p className="agenda-caption">Hanya perubahan dari halaman terakhir. Tidak disalin ke agenda bersama.</p>
        {allDay.length ? <ul>{allDay.map((item, index) => <li key={index}>
          {item.title} · Seharian · {allDayLabel(item.startDate, item.endDateExclusive)}
        </li>)}</ul> : <p>Tidak ada acara seharian pada halaman ini.</p>}
      </section>}
      {page && !page.entries.length && <p>Belum ada agenda untuk ditinjau.</p>}
      {page?.entries.map((entry) => (
        <article key={entry.id} className="agenda-item" aria-label={entry.title}>
          <div>
            <h4>{entry.title}</h4>
            <p>{formatWibRange(entry.startsAt, entry.endsAt)}</p>
          </div>
          <button type="button" disabled={busy} onClick={() => importEvent(entry)}>Impor ke agenda bersama</button>
        </article>
      ))}
      {Boolean(page?.reviews.length || page?.nextReview) && <h4>Perubahan agenda yang sudah terhubung</h4>}
      {page?.reviews.map((review) => (
        <article key={review.agendaId} className="agenda-item" aria-label={`Tinjau ${review.local.title}`}>
          <div>
            <h4>{review.local.title}</h4>
            <p>AYN · {formatWibRange(review.local.startsAt, review.local.endsAt)}
              {review.local.status === 'cancelled' && ' · Dibatalkan'}</p>
            {review.google ? (
              <p>Google · {review.google.title} · {formatWibRange(review.google.startsAt, review.google.endsAt)}</p>
            ) : <p>Google · Dibatalkan</p>}
          </div>
          <div className="agenda-actions">
            <button type="button" disabled={busy || review.local.status === 'cancelled'} onClick={() => reconcile(review, 'google')}>
              Terapkan versi Google
            </button>
            <button type="button" disabled={busy} onClick={() => reconcile(review, 'local')}>Pertahankan AYN</button>
          </div>
        </article>
      ))}
      {page?.nextReview && (
        <button type="button" disabled={busy} onClick={() => perform(async () => { await load(undefined, page.nextReview ?? undefined) })}>
          Muat tinjauan perubahan berikutnya
        </button>
      )}
      {page?.next && (
        <button type="button" disabled={busy} onClick={() => perform(async () => { await load(page.next ?? undefined) })}>
          Muat pratinjau berikutnya
        </button>
      )}
      {busy && <p aria-live="polite">Memeriksa agenda…</p>}
      {feedback && <p aria-live="polite">{feedback}</p>}
      {SeriesImport && mandateId && (
        <Suspense fallback={null}><SeriesImport endpoint={endpoint} mandateId={mandateId} onImported={onImported} /></Suspense>
      )}
    </details>
  )
}
