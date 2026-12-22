import {
  googleDayOfficePage, googleDaySeriesPreview, googleSeriesDiscoveryResponse, googleTimedSeriesPreview,
  recurringDayImportReceipt, recurringImportReceipt,
} from '@ayn/contracts'
import type { GoogleSeries } from '@ayn/contracts'
import { useRef, useState } from 'react'
import { formatWib, formatWibRange } from './wib-display'

// Loopback rehearsal UI. It is mounted only by the opt-in development build and never sends
// titles, dates or Google identifiers of its own: it relays the server-issued id + revision.
const maxDays = 31
const maxSelected = 20
const dayMs = 86_400_000
const zone = 'Asia/Jakarta'
const dayLabel = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' })
const todayWib = () => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date())
const shiftDate = (date: string, days: number) => new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10)
const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))
  && new Date(Date.parse(value)).toISOString().slice(0, 10) === value && value >= '1970-01-01'

function dayRange(startDate: string, endDateExclusive: string) {
  const start = new Date(startDate)
  const last = new Date(Date.parse(endDateExclusive) - dayMs)
  return start.getTime() === last.getTime() ? dayLabel.format(start) : dayLabel.formatRange(start, last)
}

type Row = { id: string; revision?: string; title?: string; label: string; cancelled: boolean }
type Preview = { series: GoogleSeries; from: string; toExclusive: string; rows: Row[]; complete: boolean }
type Copy = { id: string; title: string; label: string }

function problem(status: number) {
  if (status === 401) return 'Masuk kembali untuk melanjutkan.'
  if (status === 404) return 'Seri berulang tidak tersedia untuk kalender atau akses ini.'
  if (status === 400) return 'Rentang tanggal atau pilihan tidak berlaku. Periksa lalu coba lagi.'
  if (status === 429) return 'Terlalu banyak permintaan. Coba lagi sebentar lagi.'
  if (status === 503) return 'Layanan Google Calendar belum tersedia. Coba lagi nanti.'
  return 'Seri berulang belum dapat diproses. Coba lagi.'
}

export default function GoogleSeriesImport({ endpoint, mandateId, onImported }: {
  endpoint: string; mandateId: string; onImported: () => void
}) {
  const [from, setFrom] = useState(todayWib)
  const [to, setTo] = useState(() => shiftDate(todayWib(), 30))
  const [discovery, setDiscovery] = useState<{ series: GoogleSeries[]; complete: boolean }>()
  const [choice, setChoice] = useState('')
  const [preview, setPreview] = useState<Preview>()
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [consent, setConsent] = useState(false)
  const [copies, setCopies] = useState<Copy[]>()
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const epoch = useRef(0)
  const base = `${endpoint}/changes`

  const exclusive = validDate(to) ? shiftDate(to, 1) : ''
  const span = validDate(from) && validDate(to) ? (Date.parse(to) - Date.parse(from)) / dayMs + 1 : 0
  const windowProblem = !validDate(from) || !validDate(to) ? 'Isi tanggal mulai dan akhir yang valid.'
    : span < 1 ? 'Tanggal akhir tidak boleh sebelum tanggal mulai.'
      : span > maxDays ? `Rentang maksimal ${maxDays} hari.` : ''

  function clearResults() {
    epoch.current += 1
    setDiscovery(undefined); setChoice(''); setPreview(undefined)
    setSelected(new Set()); setConsent(false); setCopies(undefined); setFeedback('')
  }

  async function post(path: string, body: unknown) {
    return fetch(base + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify(body),
    })
  }

  async function run(job: (mine: number) => Promise<void>) {
    const mine = epoch.current
    setBusy(true); setFeedback('')
    try { await job(mine) } catch {
      if (mine === epoch.current) setFeedback('Seri berulang belum dapat diproses. Coba lagi.')
    } finally { setBusy(false) }
  }

  async function readPreview(series: GoogleSeries, mine: number, fromDate: string, toExclusive: string) {
    const response = series.shape === 'all_day'
      ? await post('/recurring-day-preview', { seriesId: series.seriesId, fromDate, toDateExclusive: toExclusive })
      : await post('/recurring-preview', {
        seriesId: series.seriesId, from: `${fromDate}T00:00:00+07:00`, toExclusive: `${toExclusive}T00:00:00+07:00`,
      })
    if (mine !== epoch.current) return false
    if (!response.ok) { setPreview(undefined); setFeedback(problem(response.status)); return false }
    const body: unknown = await response.json()
    if (mine !== epoch.current) return false
    let rows: Row[]
    let complete: boolean
    if (series.shape === 'all_day') {
      const parsed = googleDaySeriesPreview.parse(body)
      complete = parsed.complete
      rows = parsed.occurrences.map((item) => item.status === 'cancelled'
        ? { id: item.id, label: `Dibatalkan di Google · tanggal asli ${dayRange(item.originalStartDate, shiftDate(item.originalStartDate, 1))}`, cancelled: true }
        : { id: item.id, revision: item.revision, title: item.title, label: `Seharian · ${dayRange(item.startDate, item.endDateExclusive)}`, cancelled: false })
    } else {
      const parsed = googleTimedSeriesPreview.parse(body)
      complete = parsed.complete
      rows = parsed.occurrences.map((item) => item.status === 'cancelled'
        ? { id: item.id, label: `Dibatalkan di Google · jadwal asli ${formatWib(item.originalStartAt)}`, cancelled: true }
        : { id: item.id, revision: item.revision, title: item.title, label: formatWibRange(item.startsAt, item.endsAt), cancelled: false })
    }
    setPreview({ series, from: fromDate, toExclusive, rows, complete })
    setSelected(new Set()); setConsent(false); setCopies(undefined)
    if (!complete) setFeedback('Hasil terpotong. Persempit rentang tanggal; impor ditahan sampai hasil lengkap.')
    return true
  }

  function discover() {
    if (windowProblem) return
    clearResults()
    return run(async (mine) => {
      const response = await post('/series-discovery', { fromDate: from, toDateExclusive: exclusive })
      if (mine !== epoch.current) return
      if (!response.ok) { setFeedback(problem(response.status)); return }
      const result = googleSeriesDiscoveryResponse.parse(await response.json())
      if (mine !== epoch.current) return
      setDiscovery(result)
      if (!result.series.length) setFeedback('Tidak ada seri berulang pada rentang ini.')
      else if (!result.complete) setFeedback('Hasil terbatas. Seri yang tidak tampil bukan berarti dibatalkan; persempit rentang tanggal.')
    })
  }

  function review() {
    const series = discovery?.series.find((item) => item.seriesId === choice)
    if (!series || windowProblem) return
    return run((mine) => readPreview(series, mine, from, exclusive).then(() => undefined))
  }

  function toggle(id: string) {
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else if (next.size < maxSelected) next.add(id)
      return next
    })
  }

  function approve() {
    if (!preview || !preview.complete || !consent || !selected.size) return
    const chosen = preview.rows.filter((row) => selected.has(row.id) && !row.cancelled && row.revision)
      .map((row) => ({ id: row.id, revision: row.revision! }))
    if (!chosen.length || chosen.length > maxSelected) return
    const { series, from: fromDate, toExclusive } = preview
    return run(async (mine) => {
      const day = series.shape === 'all_day'
      const response = day
        ? await post('/recurring-day-import', {
          seriesId: series.seriesId, fromDate, toDateExclusive: toExclusive, mandateId, consent: true, selected: chosen,
        })
        : await post('/recurring-import', {
          seriesId: series.seriesId, from: `${fromDate}T00:00:00+07:00`, toExclusive: `${toExclusive}T00:00:00+07:00`,
          mandateId, consent: true, selected: chosen,
        })
      if (mine !== epoch.current) return
      if (response.status === 409) {
        // Never retry with the stale revision: reload the preview and make the operator choose again.
        if (await readPreview(series, mine, fromDate, toExclusive)) {
          setFeedback('Pratinjau sudah berubah di Google. Periksa kembali sebelum mengimpor.')
        }
        return
      }
      if (!response.ok) { setFeedback(problem(response.status)); return }
      const body: unknown = await response.json()
      const entries = day ? recurringDayImportReceipt.parse(body).entries : recurringImportReceipt.parse(body).entries
      const created = entries.filter((entry) => entry.status === 'created').length
      setSelected(new Set()); setConsent(false)
      setFeedback(`${created} salinan ditambahkan, ${entries.length - created} sudah ada.`)
      if (!day) { onImported(); return }
      const ids = new Set(entries.map((entry) => ('officeEntryId' in entry ? entry.officeEntryId : '')))
      const query = new URLSearchParams({ mandateId, startDate: fromDate, endDateExclusive: toExclusive })
      const list = await fetch(`${endpoint}/all-day/imports?${query}`, { cache: 'no-store' })
      if (mine !== epoch.current) return
      if (!list.ok) { setFeedback((previous) => `${previous} Daftar salinan belum dapat dimuat.`); return }
      const page = googleDayOfficePage.parse(await list.json())
      if (mine !== epoch.current) return
      setCopies(page.entries.filter((entry) => ids.has(entry.id))
        .map((entry) => ({ id: entry.id, title: entry.title, label: dayRange(entry.startDate, entry.endDateExclusive) })))
    })
  }

  const groups = [['timed', 'Seri bertimestamp'], ['all_day', 'Seri seharian']] as const
  return (
    <section className="google-series" aria-label="Seri berulang Google" data-ayn-local="ayn-local-google-series">
      <h4>Seri berulang dari Google</h4>
      <p className="agenda-caption">Rehearsal lokal pada kalender pengujian yang dikunci. Salinan tidak dikirim kembali ke Google.</p>
      <div className="agenda-actions">
        <label>Dari tanggal
          <input type="date" value={from} disabled={busy} onChange={(event) => { setFrom(event.target.value); clearResults() }}/>
        </label>
        <label>Sampai tanggal
          <input type="date" value={to} disabled={busy} onChange={(event) => { setTo(event.target.value); clearResults() }}/>
        </label>
        <button type="button" disabled={busy || Boolean(windowProblem)} onClick={discover}>Cari seri berulang</button>
      </div>
      {windowProblem && <p className="agenda-caption" role="alert">{windowProblem}</p>}
      {discovery && discovery.series.length > 0 && (
        <div>
          {groups.map(([shape, name]) => {
            const items = discovery.series.filter((item) => item.shape === shape)
            return items.length ? (
              <fieldset key={shape} disabled={busy}>
                <legend>{name}</legend>
                {items.map((item) => (
                  <label key={item.seriesId} className="agenda-caption">
                    <input type="radio" name="google-series" checked={choice === item.seriesId}
                      onChange={() => { setChoice(item.seriesId); setPreview(undefined); setSelected(new Set()); setConsent(false); setCopies(undefined); setFeedback('') }}/>
                    {item.title}
                  </label>
                ))}
              </fieldset>
            ) : null
          })}
          <button type="button" disabled={busy || !choice} onClick={review}>Lihat kejadian</button>
        </div>
      )}
      {preview && (
        <section aria-label={`Kejadian ${preview.series.title}`}>
          <h5>{preview.series.title}</h5>
          {!preview.rows.length && <p>Tidak ada kejadian pada rentang ini.</p>}
          {preview.rows.map((row) => row.cancelled ? (
            <article key={row.id} className="agenda-item" aria-label="Kejadian dibatalkan"><p>{row.label}</p></article>
          ) : (
            <article key={row.id} className="agenda-item" aria-label={`${row.title} ${row.label}`}>
              <label>
                <input type="checkbox" checked={selected.has(row.id)}
                  disabled={busy || !preview.complete || !row.revision || (!selected.has(row.id) && selected.size >= maxSelected)}
                  onChange={() => toggle(row.id)}/>
                <span><strong>{row.title}</strong> · {row.label}</span>
              </label>
            </article>
          ))}
          <label className="agenda-caption">
            <input type="checkbox" checked={consent} disabled={busy || !preview.complete} onChange={(event) => setConsent(event.currentTarget.checked)}/>
            Saya setuju menyalin judul dan jadwal kejadian terpilih ke agenda bersama ruang kerja ini.
          </label>
          <button type="button" disabled={busy || !preview.complete || !consent || !selected.size} onClick={approve}>
            Impor kejadian terpilih ({selected.size})
          </button>
        </section>
      )}
      {copies && (
        <section aria-label="Salinan seharian">
          <h5>Salinan seharian di kantor</h5>
          {copies.length ? <ul>{copies.map((copy) => <li key={copy.id}>{copy.title} · Seharian · {copy.label}</li>)}</ul>
            : <p>Salinan belum muncul pada rentang ini.</p>}
        </section>
      )}
      {busy && <p aria-live="polite">Memproses seri berulang…</p>}
      {feedback && <p role="status" aria-live="polite">{feedback}</p>}
    </section>
  )
}
