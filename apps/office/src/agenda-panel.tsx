import { agendaPage, agendaPath } from '@ayn/contracts'
import type { AgendaEntry, sessionResponse } from '@ayn/contracts'
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { AgendaEditor } from './agenda-editor'
import { AgendaBriefing } from './agenda-briefing'
import { AgendaGoogle } from './agenda-google'
import { GoogleCalendarPanel } from './google-calendar'
import { agendaPeriod, dateInput } from './agenda-period'
import type { AgendaPeriod } from './agenda-period'
import { agendaMapLocationId } from './agenda-map-locations'

const PoraMap = lazy(() => import('./pora-map'))

type Session = ReturnType<typeof sessionResponse.parse>
type AgendaPage = ReturnType<typeof agendaPage.parse>
const fullDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long' })
const hour = new Intl.DateTimeFormat('id-ID',{hour:'2-digit',minute:'2-digit'})
const month = new Intl.DateTimeFormat('id-ID',{month:'long',year:'numeric'})
const briefDay = new Intl.DateTimeFormat('id-ID',{weekday:'short'})
const agendaDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export function AgendaPanel({ session }: { session: Session }) {
  const [selected, setSelected] = useState('')
  const [importRevision, setImportRevision] = useState(0)
  const onImported = useCallback(() => setImportRevision((revision) => revision + 1), [])
  const options = new Map<string, { name: string; principal: boolean }>()
  for (const mandate of session.mandates) {
    if (mandate.eventId || mandate.divisionId || !['owner', 'assistant'].includes(mandate.role)) continue
    options.set(mandate.workspaceId, {
      name: mandate.workspaceName,
      principal: mandate.role === 'owner' || options.get(mandate.workspaceId)?.principal === true,
    })
  }

  if (!options.size) return null
  const workspace = options.has(selected) ? selected : options.keys().next().value!
  const office = options.get(workspace)!

  return (
    <section className="agenda-panel" aria-labelledby="agenda-title">
      <div className="agenda-heading">
        <h2 id="agenda-title">Agenda pimpinan</h2>
        {options.size > 1 && (
          <label>
            Ruang kerja
            <select value={workspace} onChange={(event) => setSelected(event.target.value)}>
              {[...options].map(([id, item]) => <option key={id} value={id}>{item.name}</option>)}
            </select>
          </label>
        )}
      </div>
      <AgendaCalendar key={workspace} workspace={workspace} principal={office.principal} importRevision={importRevision} />
      <GoogleCalendarPanel workspace={workspace} onConnected={setSelected} onImported={onImported} />
    </section>
  )
}

function AgendaCalendar({ workspace, principal, importRevision }: { workspace: string; principal: boolean; importRevision: number }) {
  const [period, setPeriod] = useState<AgendaPeriod>('day')
  const [date, setDate] = useState(() => dateInput(new Date()))
  const [editor, setEditor] = useState<'new' | AgendaEntry>()
  const [refresh, setRefresh] = useState(0)
  const [briefingRevision, setBriefingRevision] = useState(0)
  const [message, setMessage] = useState('')
  const { start, end } = agendaPeriod(date, period)
  const lastDay = new Date(end)
  lastDay.setDate(lastDay.getDate() - 1)
  const previous = new Date(start)
  previous.setDate(previous.getDate() - 1)

  return (
    <>
      <div className="calendar-toolbar">
        <div className="calendar-nav" aria-label="Navigasi tanggal">
          <button type="button" aria-label="Periode sebelumnya" onClick={() => setDate(dateInput(previous))}>‹</button>
          <button type="button" aria-label="Periode berikutnya" onClick={() => setDate(dateInput(end))}>›</button>
          <div className="calendar-range">
            <strong>{period==='month'?month.format(start):fullDate.formatRange(start,lastDay)}</strong>
            <small>{Intl.DateTimeFormat().resolvedOptions().timeZone}</small>
          </div>
        </div>
        <div className="calendar-actions">
          <button type="button" onClick={() => setDate(dateInput(new Date()))}>Hari ini</button>
          <button className="agenda-primary" type="button" onClick={() => { setMessage(''); setEditor('new') }}>Tambah agenda</button>
        </div>
        <div className="calendar-filters">
          <label>Periode<select value={period} onChange={event=>setPeriod(event.target.value as AgendaPeriod)}>
            <option value="day">Harian</option><option value="week">Mingguan</option><option value="month">Bulanan</option>
          </select></label>
          <label>Tanggal<input aria-label="Tanggal agenda" type="date" min="1900-01-01" max="9998-12-31" value={date}
            onChange={event=>{if (event.target.value&&event.target.validity.valid) setDate(event.target.value)}} /></label>
        </div>
      </div>
      {message && <p className="agenda-caption" aria-live="polite">{message}</p>}
      {editor && (
        <AgendaEditor
          key={editor === 'new' ? 'new' : editor.id}
          entry={editor === 'new' ? undefined : editor}
          date={date}
          workspace={workspace}
          principal={principal}
          onClose={() => { setEditor(undefined); setRefresh((value) => value + 1) }}
          onSaved={() => { setEditor(undefined); setMessage('Agenda tersimpan.'); setRefresh((value) => value + 1) }}
        />
      )}
      <AgendaList
        key={`${start.toISOString()}/${end.toISOString()}/${refresh}/${importRevision}`}
        endpoint={agendaPath(workspace)}
        from={start.toISOString()}
        to={end.toISOString()}
        period={period}
        date={date}
        chooseDate={value=>{setDate(value);setPeriod('day')}}
        onEdit={(entry) => { setMessage(''); setEditor(entry) }}
        onCancelled={() => setBriefingRevision((value) => value + 1)}
      />
      <AgendaBriefing workspace={workspace} revision={refresh + briefingRevision + importRevision} />
    </>
  )
}

function AgendaList({ endpoint, from, to, period,date,chooseDate,onEdit,onCancelled }: {
  endpoint: string; from: string; to: string; onEdit: (entry: AgendaEntry) => void
  onCancelled: () => void; period:AgendaPeriod; date:string; chooseDate:(value:string)=>void
}) {
  const [page, setPage] = useState<AgendaPage>()
  const [cursor, setCursor] = useState<AgendaPage['next']>(null)
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [cancelling, setCancelling] = useState<string>()
  const [feedback, setFeedback] = useState('')
  const [loadError, setLoadError] = useState('')
  const [mapOpen, setMapOpen] = useState(false)
  const mapEntries = (page?.entries ?? []).flatMap((entry) => {
    const locationId = agendaMapLocationId(entry.location)
    return entry.status === 'scheduled' && locationId ? [{ id: entry.id, name: entry.title, locationId }] : []
  })

  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams({ from, to })
    if (cursor) {
      query.set('afterStart', cursor.start)
      query.set('afterId', cursor.id)
    }

    void (async () => {
      try {
        const response = await fetch(`${endpoint}?${query}`, { signal: controller.signal, cache: 'no-store' })
        if (!response.ok) {
          if (response.status === 401 || response.status === 404) {
            setPage(undefined)
            setLoadError('Sesi atau izin agenda tidak berlaku.')
            return
          }
          throw new Error('Agenda unavailable')
        }
        const result = agendaPage.parse(await response.json())
        if (!controller.signal.aborted) {
          setPage((previous) => ({
            next: result.next,
            entries: cursor ? [...(previous?.entries ?? []), ...result.entries] : result.entries,
          }))
        }
      } catch {
        if (!controller.signal.aborted) setLoadError('Agenda belum bisa dimuat.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })()
    return () => controller.abort()
  }, [endpoint, from, to, cursor, revision])

  function reload() {
    setPage(undefined)
    setCursor(null)
    setLoadError('')
    setLoading(true)
    setRevision((value) => value + 1)
  }

  async function cancel(entry: AgendaEntry) {
    if (!window.confirm(`Batalkan “${entry.title}”?`)) return
    setCancelling(entry.id)
    setFeedback('')
    try {
      const response = await fetch(`${endpoint}/${entry.id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: entry.version }),
      })
      if (response.status === 409) {
        setFeedback('Agenda sudah berubah. Daftar dimuat ulang.')
        reload()
      } else if (!response.ok) {
        setFeedback('Agenda belum bisa dibatalkan.')
        if (response.status === 401 || response.status === 404) reload()
      } else {
        setFeedback('Agenda dibatalkan.')
        onCancelled()
        reload()
      }
    } catch {
      setFeedback('Agenda belum bisa dibatalkan. Periksa koneksi dan coba lagi.')
    } finally {
      setCancelling(undefined)
    }
  }

  return (
    <div className="agenda-list">
      {period!=='day'&&<CalendarGrid from={from} to={to} period={period} selected={date}
        entries={page?.entries??[]} chooseDate={chooseDate}/>}
      {feedback && <p aria-live="polite">{feedback}</p>}
      {loadError && <p role="alert">{loadError} <button type="button" onClick={reload}>Coba lagi</button></p>}
      {loading && <p aria-live="polite">Memuat agenda…</p>}
      {!loading && page?.entries.length === 0 && <p>Belum ada agenda pada periode ini.</p>}
      {!loadError && mapEntries.length > 0 && <div className="agenda-actions">
        <button type="button" aria-expanded={mapOpen} onClick={() => setMapOpen((open) => !open)}>
          {mapOpen ? 'Tutup peta agenda' : 'Lihat peta agenda'}
        </button>
      </div>}
      {!loadError && mapOpen && mapEntries.length > 0 && <Suspense fallback={<p role="status">Memuat peta…</p>}>
        <PoraMap events={mapEntries} agenda />
      </Suspense>}
      {page?.entries.map((entry) => (
        <article key={entry.id} className="agenda-item agenda-timeline-item" aria-label={entry.title}>
          <time dateTime={entry.startsAt} className="agenda-time">{hour.format(new Date(entry.startsAt))}</time>
          <div>
            <h3>{entry.title}</h3>
            <p>{agendaDate.formatRange(new Date(entry.startsAt), new Date(entry.endsAt))}</p>
            {entry.location && <p>{entry.location}</p>}
            {entry.notes && <p className="agenda-notes">{entry.notes}</p>}
            <span className="workspace-status" data-status={entry.status}>{entry.status==='cancelled'?'Dibatalkan':'Terjadwal'}</span>
            {entry.visibility==='principal'&&<span className="workspace-status">Pribadi</span>}
            {entry.hasConflict && <p className="agenda-conflict">Berbenturan dengan agenda lain yang dapat diakses.</p>}
          </div>
          {entry.status === 'scheduled' && (
            <div className="agenda-actions">
              <button type="button" disabled={Boolean(cancelling)} onClick={() => onEdit(entry)}>Ubah</button>
              <button type="button" disabled={Boolean(cancelling)} onClick={() => void cancel(entry)}>Batalkan</button>
            </div>
          )}
          {entry.visibility === 'office' && (
            <AgendaGoogle endpoint={`${endpoint}/${entry.id}/google`} scheduled={entry.status === 'scheduled'} />
          )}
        </article>
      ))}
      {page?.next && !loadError && (
        <button type="button" disabled={loading || Boolean(cancelling)} onClick={() => {
          setCursor(page.next)
          setLoading(true)
        }}>Muat agenda berikutnya</button>
      )}
    </div>
  )
}

function CalendarGrid({from,to,period,selected,entries,chooseDate}:{
  from:string;to:string;period:'week'|'month';selected:string;entries:AgendaEntry[];chooseDate:(day:string)=>void
}) {
  const start=new Date(from), end=new Date(to), today=dateInput(new Date())
  const first=new Date(start)
  if (period==='month') first.setDate(start.getDate()-(start.getDay()+6)%7)
  const days:Date[]=[]
  for (const cursor=new Date(first);cursor<end||days.length%7!==0;cursor.setDate(cursor.getDate()+1)) days.push(new Date(cursor))
  return <div className="calendar-grid" aria-label={period==='month'?'Kalender bulanan':'Kalender mingguan'}>
    {days.slice(0,7).map(day=><span className="calendar-weekday" key={dateInput(day)}>{briefDay.format(day)}</span>)}
    {days.map(day=>{
      const key=dateInput(day), next=new Date(day)
      next.setDate(day.getDate()+1)
      const items=entries.filter(item=>item.status==='scheduled'&&new Date(item.startsAt)<next&&new Date(item.endsAt)>day)
      const inPeriod=day>=start&&day<end
      return <button type="button" key={key} className="calendar-day" data-in-period={inPeriod}
        aria-current={key===today?'date':undefined} aria-pressed={key===selected}
        aria-label={fullDate.format(day)+(items.length?', '+items.length+' agenda dimuat':'')} onClick={()=>chooseDate(key)}>
        <span>{day.getDate()}</span>
        {items.length>0&&<small><i aria-hidden="true"/>{items.length}<span className="sr-only"> agenda</span></small>}
      </button>
    })}
  </div>
}
