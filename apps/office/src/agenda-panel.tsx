import { agendaIcs,agendaIcsEntries } from './agenda-ics'
import {DeskState} from './desk-system'
import { agendaPage, agendaPath } from '@ayn/contracts'
import type { AgendaEntry, sessionResponse } from '@ayn/contracts'
import { lazy, Suspense, useCallback, useEffect, useId, useState } from 'react'
import { AgendaEditor } from './agenda-editor'
import { AgendaBriefing } from './agenda-briefing'
import { AgendaGoogle } from './agenda-google'
import { GoogleCalendarPanel } from './google-calendar'
import {hasGoogleReturn} from './google-return'
import './native-agenda-tasks.css'
import './desk-planning.css'
import './premium-agenda.css'
import {OfficeIcon} from './office-icon'
import { activeAgendaRanges, agendaDayEntries, agendaHasMarker, agendaInstant, agendaPeriod, agendaZone, dateInput, shiftDay } from './agenda-period'
import type { AgendaPeriod } from './agenda-period'
import {WorkspaceDetail} from './workspace-sheet'
import { agendaMapMarkers } from './agenda-map-locations'

const PoraMap = lazy(() => import('./pora-map'))

type Session = ReturnType<typeof sessionResponse.parse>
type AgendaPage = ReturnType<typeof agendaPage.parse>
const fullDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long',timeZone:agendaZone })
const hour = new Intl.DateTimeFormat('id-ID',{hour:'2-digit',minute:'2-digit',timeZone:agendaZone})
const month = new Intl.DateTimeFormat('id-ID',{month:'long',year:'numeric',timeZone:agendaZone})
const calendarDayName = new Intl.DateTimeFormat('id-ID',{weekday:'long',timeZone:agendaZone})
const calendarDayNumber = new Intl.DateTimeFormat('id-ID',{day:'numeric',timeZone:agendaZone})
const calendarMonthLabel = new Intl.DateTimeFormat('id-ID',{month:'long',day:'numeric',timeZone:agendaZone})
const briefDay = new Intl.DateTimeFormat('id-ID',{weekday:'short',timeZone:agendaZone})
const agendaDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short',timeZone:agendaZone })

export function AgendaPanel({ session, active }: { session: Session; active: boolean }) {
  const [selected, setSelected] = useState('')
  const [googleOpen,setGoogleOpen]=useState(hasGoogleReturn)
  const [importRevision, setImportRevision] = useState(0)
  const onImported = useCallback(() => setImportRevision((revision) => revision + 1), [])
  const options = new Map<string, { name: string; principal: boolean; mandateId: string }>()
  for (const mandate of session.mandates) {
    if (mandate.eventId || mandate.divisionId || !['owner', 'assistant'].includes(mandate.role)) continue
    options.set(mandate.workspaceId, {
      name: mandate.workspaceName,
      principal: mandate.role === 'owner' || options.get(mandate.workspaceId)?.principal === true,
      mandateId: mandate.role === 'owner' || !options.get(mandate.workspaceId) ? mandate.id : options.get(mandate.workspaceId)!.mandateId,
    })
  }

  if (!options.size) return null
  const workspace = options.has(selected) ? selected : options.keys().next().value!
  const office = options.get(workspace)!

  return (
    <section className="agenda-panel slice-page slice-agenda native-agenda desk-page desk-planning calendar-native" aria-labelledby="agenda-title">
      <div className="calendar-identity">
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
      <AgendaCalendar key={workspace} workspace={workspace} principal={office.principal} importRevision={importRevision} active={active} />
      <details className="calendar-utility" open={googleOpen} onToggle={event=>setGoogleOpen(event.currentTarget.open)}>
        <summary><OfficeIcon name="calendar"/><span>Pengaturan Google Calendar</span><OfficeIcon name="arrow"/></summary>
        <GoogleCalendarPanel workspace={workspace} mandateId={office.mandateId} onConnected={setSelected} onImported={onImported} />
      </details>
    </section>
  )
}

function AgendaCalendar({ workspace, principal, importRevision, active }: { workspace: string; principal: boolean; importRevision: number; active: boolean }) {
  const [period,setPeriod]=useState<AgendaPeriod>('week')
  const [date,setDate]=useState(()=>dateInput(new Date()))
  const [sheet,setSheet]=useState<'new'|'filter'>()
  const [status,setStatus]=useState<'all'|'scheduled'|'cancelled'>('all')
  const [visibility,setVisibility]=useState<'all'|'office'|'principal'>('all')
  const [refresh,setRefresh]=useState(0)
  const [briefingRevision,setBriefingRevision]=useState(0)
  const [briefingOpen,setBriefingOpen]=useState(false)
  const [message,setMessage]=useState('')
  const {first,next,start,end}=agendaPeriod(date,period)
  const calendarTitle=period==='day'?calendarMonthLabel.format(start):month.format(agendaInstant(date+'T12:00'))
  const filterActive=status!=='all'||visibility!=='all'

  return <>
    <div className="calendar-control">
      <div className="calendar-period-switch" role="group" aria-label="Periode">
        {([['day','Hari'],['week','Minggu'],['month','Bulan']] as const).map(([value,label])=>
          <button type="button" key={value} aria-pressed={period===value} onClick={()=>setPeriod(value)}>{label}</button>)}
      </div>
      <div className="calendar-global-actions">
        <button className="calendar-icon-button" type="button" aria-label={filterActive?'Filter aktif':'Filter'} data-pending={filterActive}
          onClick={()=>setSheet('filter')}><CalendarGlyph name="filter"/></button>
        <button className="calendar-add" type="button" aria-label="Tambah agenda" onClick={()=>{setMessage('');setSheet('new')}}><CalendarGlyph name="add"/></button>
      </div>
    </div>
    <div className="calendar-range-bar">
      <h3 aria-live="polite">{calendarTitle}</h3>
      <div className="calendar-stepper">
        <button className="calendar-icon-button" type="button" aria-label="Periode sebelumnya" disabled={first<='1900-01-07'}
          onClick={()=>setDate(shiftDay(first,-1))}><CalendarGlyph name="previous"/></button>
        <button className="calendar-today" type="button" onClick={()=>setDate(dateInput(new Date()))}>Hari ini</button>
        <button className="calendar-icon-button" type="button" aria-label="Periode berikutnya" disabled={next>'9998-12-31'}
          onClick={()=>setDate(next)}><CalendarGlyph name="next"/></button>
      </div>
    </div>
    {message&&<p className="slice-message" role="status">{message}</p>}
    {sheet==='filter'&&<WorkspaceDetail title="Filter agenda" onClose={()=>setSheet(undefined)}>
      <form onSubmit={event=>{
        event.preventDefault()
        const values=new FormData(event.currentTarget)
        const nextStatus=values.get('status')
        const nextVisibility=values.get('visibility')
        setDate(String(values.get('date')))
        setStatus(nextStatus==='scheduled'||nextStatus==='cancelled'?nextStatus:'all')
        setVisibility(nextVisibility==='office'||nextVisibility==='principal'?nextVisibility:'all')
        setSheet(undefined)
      }}>
      <div className="agenda-fields calendar-form-grid">
        <label>Lompat ke tanggal<input aria-label="Tanggal agenda" type="date" name="date" min="1900-01-01" max="9998-12-31" defaultValue={date} required /></label>
        <label>Status<select name="status" defaultValue={status}>
          <option value="all">Semua status</option><option value="scheduled">Terjadwal</option><option value="cancelled">Dibatalkan</option>
        </select></label>
        {principal&&<label>Akses<select name="visibility" defaultValue={visibility}>
          <option value="all">Semua agenda</option><option value="office">Ruang kerja</option><option value="principal">Pribadi</option>
        </select></label>}
      </div>
      <button className="agenda-primary" type="submit">Tampilkan agenda</button>
      </form>
    </WorkspaceDetail>}
    {sheet==='new'&&<WorkspaceDetail title="Agenda baru" onClose={()=>setSheet(undefined)}>
      <AgendaEditor date={date} workspace={workspace} principal={principal} onClose={()=>setSheet(undefined)}
        onSaved={()=>{setSheet(undefined);setMessage('Agenda tersimpan.');setRefresh(value=>value+1)}}/>
    </WorkspaceDetail>}
    <AgendaList key={[start.toISOString(),end.toISOString(),refresh,importRevision].join('/')} endpoint={agendaPath(workspace)} workspace={workspace} principal={principal}
      from={start.toISOString()} to={end.toISOString()} first={first} next={next}
      period={period} date={date} chooseDate={setDate} status={status} visibility={visibility}
      onChanged={()=>setBriefingRevision(value=>value+1)} />
    <details className="calendar-utility" open={briefingOpen} onToggle={event=>setBriefingOpen(event.currentTarget.open)}>
      <summary><OfficeIcon name="approval"/><span>Briefing hari ini</span><OfficeIcon name="arrow"/></summary>
      {active&&briefingOpen&&<AgendaBriefing workspace={workspace} revision={refresh+briefingRevision+importRevision}/>}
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
  const visible=(page?.entries??[]).filter(entry=>visibility==='all'||entry.visibility===visibility)
  const filtered=visible.filter(entry=>status==='all'||entry.status===status)
  const dayEntries=agendaDayEntries(filtered,dateRange.start,dateRange.end)
  const hasMore=Boolean(page?.next)
  const coverageId=useId()
  const exportHint=useId()
  const uncertain=loadError?'Penanda belum dapat diperbarui.':loading?'Memuat penanda…':hasMore?'Penanda baru mencakup agenda yang dimuat.':''
  const selected=page?.entries.find(entry=>entry.id===detail)
  const mapEntries = agendaMapMarkers(dayEntries)
  const exported=agendaIcsEntries(dayEntries)
  const exportReason=loading?'Tunggu hingga agenda selesai dimuat.':loadError?'Muat ulang agenda sebelum mengunduh.':
    hasMore?'Muat semua halaman sebelum mengunduh.':cancelling?'Tunggu hingga pembatalan selesai.':
    !exported.length?'Tidak ada agenda aktif ruang kerja pada tampilan ini.':'Hanya judul dan waktu agenda aktif ruang kerja.'

  function downloadCalendar() {
    if (loading||loadError||hasMore||cancelling||!exported.length) return
    let url=''
    try {
      url=URL.createObjectURL(new Blob([agendaIcs(exported)],{type:'text/calendar;charset=utf-8'}))
      const link=document.createElement('a')
      link.href=url
      link.download='ayn-agenda-'+date+'.ics'
      document.body.append(link)
      try {link.click()} finally {link.remove()}
    } catch {
      setFeedback('Agenda belum dapat diunduh.')
    } finally {
      if (url) window.setTimeout(()=>URL.revokeObjectURL(url),1000)
    }
  }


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

  return <div className="calendar-view" data-period={period}>
    {period!=='day'&&<section className="calendar-dates">
      <CalendarGrid first={first} next={next} period={period} selected={date} entries={filtered} notice={uncertain?coverageId:undefined} chooseDate={value=>{
        setDetail(undefined);setMapOpen(false);chooseDate(value)
      }}/>
      {uncertain&&<p className="calendar-partial" id={coverageId}>{uncertain}</p>}
    </section>}
    <section className="calendar-timeline agenda-list" aria-label="Timeline agenda">
      <header className="calendar-day-head">
        <time dateTime={date} aria-hidden="true">{calendarDayNumber.format(dateRange.start)}</time>
        <div><h3 aria-label={fullDate.format(dateRange.start)}>{calendarDayName.format(dateRange.start)}</h3>
          <p>{dayEntries.length>0?dayEntries.length+(hasMore||loadError?' dimuat':' agenda')+' · ':''}WIB</p></div>
        {mapEntries.length>0&&<button className="calendar-icon-button" type="button" aria-expanded={mapOpen}
          aria-label={mapOpen?'Tutup peta agenda':'Lihat peta agenda'} onClick={()=>setMapOpen(value=>!value)}><OfficeIcon name="pin"/></button>}
      </header>
      <div className="calendar-detail-actions">
        <button className="calendar-today" type="button" aria-describedby={exportHint}
          disabled={Boolean(loading||loadError||hasMore||cancelling||!exported.length)} onClick={downloadCalendar}>Unduh agenda (.ics)</button>
        <p id={exportHint} className="calendar-partial">{exportReason}</p>
      </div>
      {feedback&&<p role="status">{feedback}</p>}
      {loadError&&<DeskState kind="error" title={loadError} action="Coba lagi" onAction={reload}/>}
      {loading&&<DeskState kind="loading" title="Memuat agenda…"/>}
      {!loadError&&!loading&&!dayEntries.length&&<DeskState kind="empty" title={hasMore?'Belum ada agenda pada hasil yang dimuat.':status!=='all'||visibility!=='all'?'Tidak ada agenda yang cocok pada tanggal ini.':'Belum ada agenda pada tanggal ini.'}
        detail={hasMore?'Muat halaman berikutnya untuk melanjutkan.':undefined}/>}
      {mapOpen&&mapEntries.length>0&&<Suspense fallback={<p role="status">Memuat peta…</p>}>
        <PoraMap events={mapEntries} agenda/>
      </Suspense>}
      {dayEntries.map(entry=><article key={entry.id} className="calendar-event" data-status={entry.status} aria-label={entry.title}>
        <div className="calendar-event-time">
          {Date.parse(entry.startsAt)<+dateRange.start?<small>Lanjutan</small>:<time dateTime={entry.startsAt}>{hour.format(new Date(entry.startsAt))}</time>}
          {Date.parse(entry.endsAt)>+dateRange.end?<small>Berlanjut</small>:<time className="calendar-event-end" dateTime={entry.endsAt}>{hour.format(new Date(entry.endsAt))}</time>}
        </div>
        <button type="button" className="calendar-event-hit" aria-haspopup="dialog" onClick={()=>{setDetail(entry.id);setEditing(false)}}>
          <span><strong>{entry.title}</strong>{entry.location&&<small>{entry.location}</small>}
            {(entry.status==='cancelled'||entry.hasConflict||entry.visibility==='principal')&&<small className="calendar-event-state">
              {[entry.status==='cancelled'?'Dibatalkan':'',entry.hasConflict?'Bentrok':'',entry.visibility==='principal'?'Pribadi':''].filter(Boolean).join(' · ')}
            </small>}</span>
          <OfficeIcon name="arrow"/>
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
        {selected.status==='scheduled'&&<div className="calendar-detail-actions">
          <button className="agenda-primary" type="button" disabled={Boolean(cancelling)} onClick={()=>setEditing(true)}>Ubah agenda</button>
          <button type="button" disabled={Boolean(cancelling)} onClick={()=>void cancel(selected)}>Batalkan</button>
        </div>}
        {selected.visibility==='office'&&<AgendaGoogle endpoint={endpoint+'/'+selected.id+'/google'} scheduled={selected.status==='scheduled'}/>}
      </>}
    </WorkspaceDetail>}
  </div>
}

function CalendarGrid({first,next,period,selected,entries,notice,chooseDate}:{
  first:string;next:string;period:'week'|'month';selected:string;entries:AgendaEntry[];notice?:string;chooseDate:(day:string)=>void
}) {
  const offset=period==='month'?(new Date(first+'T12:00Z').getUTCDay()+6)%7:0
  const begin=shiftDay(first,-offset)
  const today=dateInput(new Date())
  const ranges=activeAgendaRanges(entries)
  const days:string[]=[]
  for (let key=begin;key<next||days.length%7!==0;key=shiftDay(key,1)) days.push(key)
  return <div className="calendar-grid calendar-native-grid" data-period={period} aria-label={period==='month'?'Kalender bulanan':'Kalender mingguan'} aria-describedby={notice}>
    {days.slice(0,7).map(key=><span className="calendar-weekday" key={key}>{briefDay.format(agendaInstant(key+'T12:00'))}</span>)}
    {days.map(key=>{
      const {start,end}=agendaPeriod(key,'day')
      const marked=agendaHasMarker(ranges,start,end)
      const inPeriod=key>=first&&key<next
      const hint=marked?', ada agenda':!inPeriod?', buka tanggal ini untuk memuat agenda':''
      return <button type="button" key={key} className="calendar-day" data-date={key} data-in-period={inPeriod}
        aria-current={key===today?'date':undefined} aria-pressed={key===selected}
        aria-label={fullDate.format(new Date(+start+12*3600000))+hint} onClick={()=>chooseDate(key)}>
        <span>{Number(key.slice(-2))}</span><i aria-hidden="true" data-agenda={marked}/>
      </button>
    })}
  </div>
}


function CalendarGlyph({name}:{name:'previous'|'next'|'filter'|'add'}) {
  const paths={previous:'m14 6-6 6 6 6',next:'m10 6 6 6-6 6',filter:'M4 7h16M7 12h10m-7 5h4',add:'M12 5v14M5 12h14'}
  return <svg className="office-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>
}
