import {DeskState} from './desk-system'
import { agendaPage, agendaPath } from '@ayn/contracts'
import type { AgendaEntry, sessionResponse } from '@ayn/contracts'
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { AgendaEditor } from './agenda-editor'
import { AgendaBriefing } from './agenda-briefing'
import { AgendaGoogle } from './agenda-google'
import { GoogleCalendarPanel } from './google-calendar'
import {hasGoogleReturn} from './google-return'
import './native-agenda-tasks.css'
import './desk-planning.css'
import { agendaDayEntries, agendaInstant, agendaPeriod, agendaZone, dateInput, shiftDay } from './agenda-period'
import type { AgendaPeriod } from './agenda-period'
import {WorkspaceDetail} from './workspace-sheet'
import { agendaMapMarkers } from './agenda-map-locations'

const PoraMap = lazy(() => import('./pora-map'))

type Session = ReturnType<typeof sessionResponse.parse>
type AgendaPage = ReturnType<typeof agendaPage.parse>
const fullDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long',timeZone:agendaZone })
const hour = new Intl.DateTimeFormat('id-ID',{hour:'2-digit',minute:'2-digit',timeZone:agendaZone})
const month = new Intl.DateTimeFormat('id-ID',{month:'long',year:'numeric',timeZone:agendaZone})
const briefDay = new Intl.DateTimeFormat('id-ID',{weekday:'short',timeZone:agendaZone})
const agendaDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short',timeZone:agendaZone })

export function AgendaPanel({ session }: { session: Session }) {
  const [selected, setSelected] = useState('')
  const [googleOpen,setGoogleOpen]=useState(hasGoogleReturn)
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
    <section className="agenda-panel slice-page slice-agenda native-agenda desk-page desk-planning" aria-labelledby="agenda-title">
      <div className="agenda-heading desk-page-header">
        <div><p className="desk-page-kicker">Kalender kantor</p><h2 id="agenda-title">Agenda pimpinan</h2></div>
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
      <details className="slice-secondary" open={googleOpen} onToggle={event=>setGoogleOpen(event.currentTarget.open)}>
        <summary>Pengaturan Google Calendar</summary>
        <GoogleCalendarPanel workspace={workspace} onConnected={setSelected} onImported={onImported} />
      </details>
    </section>
  )
}

function AgendaCalendar({ workspace, principal, importRevision }: { workspace: string; principal: boolean; importRevision: number }) {
  const [period,setPeriod]=useState<AgendaPeriod>('week')
  const [date,setDate]=useState(()=>dateInput(new Date()))
  const [sheet,setSheet]=useState<'new'|'filter'>()
  const [status,setStatus]=useState<'all'|'scheduled'|'cancelled'>('all')
  const [visibility,setVisibility]=useState<'all'|'office'|'principal'>('all')
  const [refresh,setRefresh]=useState(0)
  const [briefingRevision,setBriefingRevision]=useState(0)
  const [message,setMessage]=useState('')
  const {first,next,start,end}=agendaPeriod(date,period)
  const calendarTitle=period==='month'?month.format(start):period==='day'?fullDate.format(start):
    fullDate.formatRange(start,new Date(+end-1))

  return <>
    <div className="slice-actions desk-toolbar">
      <div className="slice-segments" role="group" aria-label="Periode">
        {([['day','Hari'],['week','Minggu'],['month','Bulan']] as const).map(([value,label])=>
          <button type="button" key={value} aria-pressed={period===value} onClick={()=>setPeriod(value)}>{label}</button>)}
      </div>
      <div className="slice-action-group">
        <button type="button" onClick={()=>setSheet('filter')}>{status!=='all'||visibility!=='all'?'Filter aktif':'Filter'}</button>
        <button className="agenda-primary" type="button" onClick={()=>{setMessage('');setSheet('new')}}>+ Tambah agenda</button>
      </div>
    </div>
    <div className="calendar-navigation">
      <div className="calendar-range"><strong>{calendarTitle}</strong><small>WIB · {agendaZone}</small></div>
      <div className="slice-action-group">
        <button type="button" aria-label="Periode sebelumnya" disabled={first<='1900-01-07'}
          onClick={()=>setDate(shiftDay(first,-1))}>‹</button>
        <button type="button" onClick={()=>setDate(dateInput(new Date()))}>Hari ini</button>
        <button type="button" aria-label="Periode berikutnya" disabled={next>'9998-12-31'}
          onClick={()=>setDate(next)}>›</button>
      </div>
    </div>
    {message&&<p className="slice-message" role="status">{message}</p>}
    {sheet==='filter'&&<WorkspaceDetail title="Filter agenda" onClose={()=>setSheet(undefined)}>
      <div className="agenda-fields">
        <label>Lompat ke tanggal<input aria-label="Tanggal agenda" type="date" min="1900-01-01" max="9998-12-31" value={date}
          onChange={event=>{if (event.target.value&&event.target.validity.valid) setDate(event.target.value)}} /></label>
        <label>Status<select value={status} onChange={event=>setStatus(event.target.value as typeof status)}>
          <option value="all">Semua status</option><option value="scheduled">Terjadwal</option><option value="cancelled">Dibatalkan</option>
        </select></label>
        {principal&&<label>Akses<select value={visibility} onChange={event=>setVisibility(event.target.value as typeof visibility)}>
          <option value="all">Semua agenda</option><option value="office">Ruang kerja</option><option value="principal">Pribadi</option>
        </select></label>}
      </div>
      <button className="agenda-primary" type="button" onClick={()=>setSheet(undefined)}>Tampilkan agenda</button>
    </WorkspaceDetail>}
    {sheet==='new'&&<WorkspaceDetail title="Agenda baru" onClose={()=>setSheet(undefined)}>
      <AgendaEditor date={date} workspace={workspace} principal={principal} onClose={()=>setSheet(undefined)}
        onSaved={()=>{setSheet(undefined);setMessage('Agenda tersimpan.');setRefresh(value=>value+1)}}/>
    </WorkspaceDetail>}
    <AgendaList key={[start.toISOString(),end.toISOString(),refresh,importRevision].join('/')} endpoint={agendaPath(workspace)} workspace={workspace} principal={principal}
      from={start.toISOString()} to={end.toISOString()} first={first} next={next}
      period={period} date={date} chooseDate={setDate} status={status} visibility={visibility}
      onChanged={()=>setBriefingRevision(value=>value+1)} />
    <details className="slice-secondary"><summary>Briefing hari ini</summary>
      <AgendaBriefing workspace={workspace} revision={refresh+briefingRevision+importRevision}/>
    </details>
  </>
}

function AgendaList({endpoint,workspace,principal,from,to,first,next,period,date,chooseDate,status,visibility,onChanged}:{
  endpoint:string;workspace:string;principal:boolean;from:string;to:string;first:string;next:string;
  period:AgendaPeriod;date:string;chooseDate:(value:string)=>void;status:string;visibility:string;onChanged:()=>void
}) {
  const [page, setPage] = useState<AgendaPage>()
  const [cursor, setCursor] = useState<AgendaPage['next']>(null)
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [cancelling, setCancelling] = useState<string>()
  const [feedback, setFeedback] = useState('')
  const [loadError, setLoadError] = useState('')
  const [detail,setDetail]=useState<string>()
  const [editing,setEditing]=useState(false)
  const [mapOpen,setMapOpen]=useState(false)
  const dateRange=agendaPeriod(date,'day')
  const visible=(page?.entries??[]).filter(entry=>(status==='all'||entry.status===status)&&
    (visibility==='all'||entry.visibility===visibility))
  const dayEntries=agendaDayEntries(visible,dateRange.start,dateRange.end)
  const selected=page?.entries.find(entry=>entry.id===detail)
  const mapEntries = agendaMapMarkers(dayEntries)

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
        setDetail(undefined)
        onChanged()
        reload()
      }
    } catch {
      setFeedback('Agenda belum bisa dibatalkan. Periksa koneksi dan coba lagi.')
    } finally {
      setCancelling(undefined)
    }
  }

  return <div className={'slice-calendar-layout'+(period==='day'?' slice-calendar-day':'')}>
    {period!=='day'&&<section className="slice-calendar-surface">
      <header className="desk-planning-caption"><p className="desk-page-kicker">Pilih tanggal</p><p>Lihat agenda terjadwal di hari yang dipilih.</p></header>
      <CalendarGrid first={first} next={next} period={period} selected={date} entries={visible} chooseDate={value=>{
        setDetail(undefined);setMapOpen(false);chooseDate(value)
      }}/>
      {page?.next&&<p className="slice-muted">Indikator mengikuti agenda yang sudah dimuat.</p>}
    </section>}
    <section className="slice-timeline agenda-list desk-worklist" aria-label="Timeline agenda">
      <div className="slice-section-head"><div><h3>{fullDate.format(dateRange.start)}</h3>
        <p>{dayEntries.length} agenda{page?.next?' dimuat':''}</p></div>
        {mapEntries.length>0&&<button type="button" aria-expanded={mapOpen} onClick={()=>setMapOpen(value=>!value)}>
          {mapOpen?'Tutup peta agenda':'Lihat peta agenda'}</button>}
      </div>
      {feedback&&<p role="status">{feedback}</p>}
      {loadError&&<DeskState kind="error" title={loadError} action="Coba lagi" onAction={reload}/>}
      {loading&&<DeskState kind="loading" title="Memuat agenda…"/>}
      {!loadError&&!loading&&!dayEntries.length&&<DeskState kind="empty" title="Belum ada agenda pada tanggal ini."/>}
      {mapOpen&&mapEntries.length>0&&<Suspense fallback={<p role="status">Memuat peta…</p>}>
        <PoraMap events={mapEntries} agenda/>
      </Suspense>}
      {dayEntries.map(entry=><article key={entry.id} className="timeline-record" aria-label={entry.title}>
        <div className="native-agenda-time">
          {Date.parse(entry.startsAt)<+dateRange.start?<small>Lanjutan</small>:<time dateTime={entry.startsAt}>{hour.format(new Date(entry.startsAt))}</time>}
          {Date.parse(entry.endsAt)>+dateRange.end?<small>Berlanjut</small>:<time className="native-agenda-end" dateTime={entry.endsAt}>{hour.format(new Date(entry.endsAt))}</time>}
        </div>
        <button type="button" className="slice-record" aria-haspopup="dialog" onClick={()=>{setDetail(entry.id);setEditing(false)}}>
          <span><strong>{entry.title}</strong><small>{entry.location||'Lokasi belum ditentukan'}</small></span>
          <span className="timeline-state"><span className="workspace-status" data-status={entry.status}>
            {entry.status==='cancelled'?'Dibatalkan':'Terjadwal'}</span>
            {entry.hasConflict&&<small className="agenda-conflict">Bentrok</small>}</span>
        </button>
      </article>)}
      {page?.next&&!loadError&&<button type="button" disabled={loading} onClick={()=>{setCursor(page.next);setLoading(true)}}>
        Muat agenda berikutnya</button>}
    </section>
    {detail&&selected&&<WorkspaceDetail title={selected.title} context={editing?'Edit agenda':'Detail agenda'}
      onClose={()=>{setDetail(undefined);setEditing(false)}}>
      {editing?<AgendaEditor entry={selected} date={date} workspace={workspace} principal={principal}
        onClose={()=>setEditing(false)} onSaved={()=>{setEditing(false);setDetail(undefined);setFeedback('Agenda tersimpan.');onChanged();reload()}}/>:<>
        <dl className="slice-detail-facts">
          <div><dt>Waktu · WIB</dt><dd>{agendaDate.formatRange(new Date(selected.startsAt),new Date(selected.endsAt))}</dd></div>
          <div><dt>Lokasi</dt><dd>{selected.location||'Lokasi belum ditentukan'}</dd></div>
          <div><dt>Status</dt><dd>{selected.status==='scheduled'?'Terjadwal':'Dibatalkan'}{selected.visibility==='principal'?' · Pribadi':''}</dd></div>
        </dl>
        {selected.notes&&<p className="agenda-notes">{selected.notes}</p>}
        {selected.hasConflict&&<p className="agenda-conflict">Berbenturan dengan agenda lain yang dapat diakses.</p>}
        {selected.status==='scheduled'&&<div className="slice-action-group">
          <button type="button" disabled={Boolean(cancelling)} onClick={()=>setEditing(true)}>Ubah agenda</button>
          <button type="button" disabled={Boolean(cancelling)} onClick={()=>void cancel(selected)}>Batalkan</button>
        </div>}
        {selected.visibility==='office'&&<AgendaGoogle endpoint={endpoint+'/'+selected.id+'/google'} scheduled={selected.status==='scheduled'}/>}
      </>}
    </WorkspaceDetail>}
  </div>
}

function CalendarGrid({first,next,period,selected,entries,chooseDate}:{
  first:string;next:string;period:'week'|'month';selected:string;entries:AgendaEntry[];chooseDate:(day:string)=>void
}) {
  const offset=period==='month'?(new Date(first+'T12:00Z').getUTCDay()+6)%7:0
  const begin=shiftDay(first,-offset)
  const today=dateInput(new Date())
  const days:string[]=[]
  for (let key=begin;key<next||days.length%7!==0;key=shiftDay(key,1)) days.push(key)
  return <div className="calendar-grid" aria-label={period==='month'?'Kalender bulanan':'Kalender mingguan'}>
    {days.slice(0,7).map(key=><span className="calendar-weekday" key={key}>{briefDay.format(agendaInstant(key+'T12:00'))}</span>)}
    {days.map(key=>{
      const {start,end}=agendaPeriod(key,'day')
      const marked=entries.some(entry=>Date.parse(entry.startsAt)<+end&&Date.parse(entry.endsAt)>+start)
      return <button type="button" key={key} className="calendar-day" data-in-period={key>=first&&key<next}
        aria-current={key===today?'date':undefined} aria-pressed={key===selected}
        aria-label={fullDate.format(new Date(+start+12*3600000))+(marked?', ada agenda':'')} onClick={()=>chooseDate(key)}>
        <span>{Number(key.slice(-2))}</span>{marked&&<i aria-hidden="true"/>}
      </button>
    })}
  </div>
}
