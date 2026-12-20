import { OfficeIcon } from './office-icon'
import './premium-operations.css'
import {DeskPageHeader,DeskState} from './desk-system'
import './desk-operations.css'
import { NativeSheet } from './native-ui'
import { poraEventCreate, poraEventsPage, poraEventUpdate, poraLocations, poraPath, poraProgramCreate, poraProgramsPage, poraProgramUpdate } from '@ayn/contracts'
import type { PoraEventsPage, PoraProgramsPage, PoraStatus } from '@ayn/contracts'
import { lazy, Suspense, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'
import { PoraReport } from './pora-report'
import { PoraCommittee } from './pora-committee'
import { useOfficePage } from './office-page'

type Program = PoraProgramsPage['entries'][number]
type Event = PoraEventsPage['entries'][number]
const PoraMap = lazy(() => import('./pora-map'))
const statuses: Record<PoraStatus, string> = { planned:'Direncanakan', active:'Berjalan', completed:'Selesai', cancelled:'Dibatalkan' }
const isOpen = (status: PoraStatus) => status === 'planned' || status === 'active'
const managerRoles = ['owner','assistant']
const eventRoles = ['event_lead','division_lead','member']
const searchTerm = (value:string) => value.trim().toLocaleLowerCase('id-ID').replace(/\s+/g,' ')
const matches = (query:string,...fields:(string|null|undefined)[]) =>
  query.split(' ').every(word=>fields.some(field=>searchTerm(field??'').includes(word)))

function PoraSearch({kind,value,onChange,visible,total}:{kind:'program'|'event';value:string;onChange:(value:string)=>void;visible:number;total:number}) {
  const hint=useId()
  const input=useRef<HTMLInputElement>(null)
  const active=Boolean(searchTerm(value))
  return <div className="native-ops-toolbar" role="search" aria-label={'Pencarian '+kind}>
    <label>Cari {kind} pada halaman ini
      <input ref={input} type="search" value={value} onChange={event=>onChange(event.target.value)}
        placeholder={kind==='event'?'Nama atau lokasi':'Nama program'} aria-describedby={hint} />
    </label>
    {value&&<button type="button" onClick={()=>{onChange('');input.current?.focus()}}>Hapus pencarian {kind}</button>}
    <p id={hint} className="agenda-caption" role="status">{active?visible+' dari '+total+' '+kind+' pada halaman ini.':'Pencarian hanya mencakup halaman ini.'}</p>
  </div>
}
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle:'medium',timeStyle:'short' })

export function PoraPanel({ mandates,active }: { mandates: AccessMandate[];active:boolean }) {
  const [selection,setSelection] = useState('')
  const candidates = mandates.filter((item) => managerRoles.includes(item.role) || eventRoles.includes(item.role))
  const mandate = candidates.find(({id}) => id === selection) ?? candidates[0]
  if (!mandate) return null
  return <section className="agenda-panel office-module desk-page pora-desk native-ops" aria-labelledby="pora-title">
    <DeskPageHeader id="pora-title" title="PORA Office" kicker="Operasional kegiatan" icon="folder"/>
    {active&&<><div className="native-ops-scope"><label>Mandat PORA<select value={mandate.id} onChange={event=>setSelection(event.target.value)}>
      {candidates.map(item=><option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
    </select></label></div>
    <PoraWorkspace key={mandate.id} base={poraPath(mandate.id)} manager={managerRoles.includes(mandate.role)}/></>}
  </section>
}

function PoraWorkspace({ base,manager }: { base:string; manager:boolean }) {
  return manager ? <Programs base={base} /> : <Events base={base} />
}

function Programs({ base }: { base:string }) {
  const [tab,setTab]=useState<'programs'|'events'>('programs')
  const [query,setQuery]=useState('')
  const [creating,setCreating] = useState(false)
  const [after,setAfter] = useState<string>()
  const [selected,setSelected] = useState('')
  const [editing,setEditing] = useState('')
  const {page,loading,error,refresh} = useOfficePage(base + '/programs' + (after ? '?after=' + after : ''),poraProgramsPage)
  const program = page?.entries.find(({id}) => id === selected)
  const term=searchTerm(query)
  const visible=page?.entries.filter(item=>matches(term,item.name))??[]
  function move(cursor?: string) {
    setEditing(''); setSelected('')
    if (cursor === after) refresh()
    else { setAfter(cursor); refresh() }
  }
  return <>
    <div className="native-ops-tabs" role="group" aria-label="Bagian PORA">
      <button type="button" aria-pressed={tab==='programs'} onClick={()=>setTab('programs')}><OfficeIcon name="folder"/> Program</button>
      <button type="button" aria-pressed={tab==='events'} onClick={()=>{setSelected('');setTab('events')}}><OfficeIcon name="calendar"/> Event</button>
    </div>
    <div className="pora-stream" hidden={tab!=='programs'}>
    <div className="native-ops-toolbar">
      <h3>Program</h3><div className="native-ops-toolbar">
      <button type="button" disabled={loading} onClick={() => move()}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Perbarui program</span></button>
      {page&&!loading&&<button type="button" className="agenda-primary" onClick={()=>setCreating(true)}>Buat program</button>}
    </div></div>
    {error&&<DeskState kind="error" title="Daftar program belum tersedia" detail={error} action="Coba lagi" onAction={refresh}/>}
    {loading&&<DeskState kind="loading" title="Memuat program…"/>}
    {!loading && page && <>
      <PoraCounts kind="Program" entries={page.entries}/>
      <PoraSearch kind="program" value={query} onChange={setQuery} visible={visible.length} total={page.entries.length}/>
      <NativeSheet open={creating} title="Buat program" onClose={()=>setCreating(false)}>
        <ProgramEditor endpoint={base + '/programs'} onSaved={() => {setCreating(false);move()}} />
      </NativeSheet>
      <ul className="agenda-list native-ops-list">
        {page.entries.length === 0 && <li><DeskState kind="empty" title="Belum ada program" detail="Buat program sebelum menjadwalkan event."/></li>}
        {page.entries.length>0&&visible.length===0&&<li><DeskState kind="empty" title="Tidak ada program yang cocok pada halaman ini."/></li>}
        {visible.map((item) => <li key={item.id} className="agenda-item" data-selected={selected===item.id}>
          <div className="w-full">
            <button type="button" className="native-ops-row" aria-label={'Lihat event program: '+item.name} onClick={()=>{setSelected(item.id);setTab('events')}}>
              <span className="native-ops-icon"><OfficeIcon name="folder"/></span>
              <span className="native-ops-row-copy"><strong>{item.name}</strong><small>{statuses[item.status]} · {item.finalReports} LPJ disahkan</small></span>
              <OfficeIcon name="arrow"/>
            </button>
            {item.description && <p className="agenda-notes native-ops-inline-copy">{item.description}</p>}
            <div className="native-ops-toolbar native-ops-inline-copy">
              {isOpen(item.status) && <button type="button" onClick={() => setEditing(editing === item.id ? '' : item.id)}>{editing === item.id ? 'Tutup editor' : 'Ubah program'}</button>}
            </div>
            <NativeSheet open={editing===item.id} title="Ubah program" eyebrow="PORA Office" description={item.name} onClose={()=>setEditing('')}>
              <ProgramEditor key={item.version} endpoint={base+'/programs/'+item.id} item={item} onSaved={()=>{setEditing('');refresh()}}/>
            </NativeSheet>
          </div>
        </li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        {after && <button type="button" onClick={() => move()}>Program halaman awal</button>}
        {page.next && <button type="button" onClick={() => move(page.next!)}>Program berikutnya</button>}
      </div>
    </>}
    </div>
    {tab==='events'&&<div className="native-ops-body">
      {program&&<button className="native-ops-back" type="button" onClick={()=>setSelected('')}><OfficeIcon name="arrow"/> Tampilkan semua event</button>}
      <Events key={program?.id ?? 'all'} base={base} program={program} />
    </div>}
  </>
}

function PoraCounts({entries,kind}:{entries:ReadonlyArray<{status:PoraStatus}>;kind:string}) {
  return <dl className="ops-strip" aria-label={kind+' pada halaman ini'}>
    <div><dt>{kind} dimuat</dt><dd>{entries.length}</dd></div>
    <div><dt>Berjalan</dt><dd>{entries.filter(e=>e.status==='active').length}</dd></div>
    <div><dt>Selesai</dt><dd>{entries.filter(e=>e.status==='completed').length}</dd></div>
  </dl>
}

function Events({ base,program }: {base:string;program?:Program}) {
  const [query,setQuery]=useState('')
  const [creating,setCreating] = useState(false)
  const [after,setAfter] = useState<string>()
  const [editing,setEditing] = useState('')
  const [committee,setCommittee] = useState('')
  const [report,setReport] = useState('')
  const [map,setMap] = useState('')
  const params = new URLSearchParams()
  if (program) params.set('programId',program.id)
  if (after) params.set('after',after)
  const endpoint = base + '/events'
  const {page,loading,error,refresh} = useOfficePage(endpoint + '?' + params,poraEventsPage)
  const term=searchTerm(query)
  const visible=page?.entries.filter(item=>matches(term,item.name,item.programName,item.venue))??[]
  function move(cursor?: string) { setAfter(cursor); setEditing(''); setCommittee(''); setReport(''); setMap(''); refresh() }
  return <section className="pora-stream" aria-label="Event administratif">
    <div className="native-ops-toolbar">
      <h3>{program ? program.name : 'Event administratif'}</h3>
      <div className="native-ops-toolbar">
        {page?.canManage&&program&&isOpen(program.status)&&<button type="button" className="agenda-primary" onClick={()=>setCreating(true)}>Buat event</button>}
        <button type="button" disabled={loading} onClick={() => move()}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Perbarui event</span></button>
        {page && <button type="button" aria-expanded={map === 'all'} onClick={() => setMap(map === 'all' ? '' : 'all')}>
          {map === 'all' ? 'Tutup peta administratif' : 'Buka peta administratif'}
        </button>}
      </div>
    </div>
    {error&&<DeskState kind="error" title="Daftar event belum tersedia" detail={error} action="Coba lagi" onAction={refresh}/>}
    {loading&&<DeskState kind="loading" title="Memuat event…"/>}
    {!loading && page && <>
      <PoraCounts kind="Event" entries={page.entries}/>
      <PoraSearch kind="event" value={query} onChange={setQuery} visible={visible.length} total={page.entries.length}/>
      <NativeSheet open={map==='all'} title="Peta kegiatan PORA" eyebrow="PORA Office" onClose={()=>setMap('')}>
        <Suspense fallback={<DeskState kind="loading" title="Memuat peta…"/>}><PoraMap events={page.entries}/></Suspense>
      </NativeSheet>
      {page.canManage && (program && isOpen(program.status) ?
        <>
          <NativeSheet open={creating} title="Buat event" onClose={()=>setCreating(false)}>
            <EventEditor endpoint={endpoint} programId={program.id} onSaved={() => {setCreating(false);move()}} />
          </NativeSheet>
        </>
        : !program && <p>Pilih program untuk membuat event.</p>)}
      <ul className="agenda-list native-ops-list">
        {page.entries.length === 0 && <li><DeskState kind="empty" title="Belum ada event administratif pada cakupan ini."/></li>}
        {page.entries.length>0&&visible.length===0&&<li><DeskState kind="empty" title="Tidak ada event yang cocok pada halaman ini."/></li>}
        {visible.map((item) => <li key={item.id} className="agenda-item">
          <div className="w-full">
            <div className="native-ops-event-title"><span className="native-ops-icon"><OfficeIcon name="calendar"/></span>
              <div><h4 className="font-semibold">{item.name}</h4><p>{item.programName} · {statuses[item.status]}</p></div>
            </div>
            <p><time dateTime={item.startsAt}>{dateTime.format(new Date(item.startsAt))}</time> – <time dateTime={item.endsAt}>{dateTime.format(new Date(item.endsAt))}</time></p>
            {item.venue && <p>{item.venue}</p>}
            {item.description && <p className="agenda-notes">{item.description}</p>}
            <div className="agenda-actions">
              {page.canManage && item.status === 'completed' && <button type="button" aria-expanded={report === item.id}
                onClick={() => setReport(report === item.id ? '' : item.id)}>{report === item.id ? 'Tutup LPJ' : 'Buka LPJ'}</button>}
              <button type="button" aria-expanded={committee === item.id} onClick={() => setCommittee(committee === item.id ? '' : item.id)}>
                {committee === item.id ? 'Tutup kepanitiaan' : 'Lihat kepanitiaan'}
              </button>
              {page.canManage && isOpen(item.status) && isOpen(item.programStatus) && <button type="button" onClick={() => setEditing(editing === item.id ? '' : item.id)}>{editing === item.id ? 'Tutup editor' : 'Ubah event'}</button>}
              {item.locationId && <button type="button" aria-expanded={map === item.id} onClick={() => setMap(map === item.id ? '' : item.id)}>
                {map === item.id ? 'Tutup peta lokasi' : 'Lihat peta lokasi'}
              </button>}
            </div>
            <NativeSheet open={map===item.id} title="Lokasi event" eyebrow="PORA Office" description={item.name} onClose={()=>setMap('')}>
              <Suspense fallback={<DeskState kind="loading" title="Memuat peta…"/>}><PoraMap events={[item]} mini/></Suspense>
            </NativeSheet>
            <NativeSheet open={page.canManage&&report===item.id} title="LPJ event" eyebrow="PORA Office" description={item.name} onClose={()=>setReport('')}>
              <PoraReport endpoint={endpoint+'/'+item.id+'/report'}/>
            </NativeSheet>
            <NativeSheet open={committee===item.id} title="Kepanitiaan" eyebrow="PORA Office" description={item.name} onClose={()=>setCommittee('')}>
              <PoraCommittee endpoint={endpoint+'/'+item.id+'/committee'} history={page.canManage&&!isOpen(item.status)}/>
            </NativeSheet>
            <NativeSheet open={editing===item.id} title="Ubah event" eyebrow="PORA Office" description={item.name} onClose={()=>setEditing('')}>
              <EventEditor key={item.version} endpoint={endpoint+'/'+item.id} programId={item.programId} item={item} onSaved={()=>{setEditing('');refresh()}}/>
            </NativeSheet>
          </div>
        </li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        {after && <button type="button" onClick={() => move()}>Event halaman awal</button>}
        {page.next && <button type="button" onClick={() => move(page.next!)}>Event berikutnya</button>}
      </div>
    </>}
  </section>
}

function StatusSelect({ status, closesAccess = false }: { status:PoraStatus; closesAccess?:boolean }) {
  const options: PoraStatus[] = status === 'planned' ? ['planned','active','cancelled'] : ['active','completed','cancelled']
  const [choice,setChoice] = useState(status)
  return <div className="agenda-span grid gap-2">
    <label>Status<select name="status" value={choice} onChange={(event) => setChoice(event.target.value as PoraStatus)}>
      {options.map((value) => <option value={value} key={value}>{statuses[value]}</option>)}
    </select></label>
    {!isOpen(choice) && <label className="!flex items-start gap-2">
      <input type="checkbox" required className="!w-auto !min-h-0 mt-1" />
      <span>{closesAccess
        ? 'Saya memahami status akhir menutup akses panitia dan tautan yang belum dipakai untuk event ini.'
        : 'Saya memahami status akhir program bersifat permanen.'}</span>
    </label>}
  </div>
}

function useSave(endpoint:string,editing:boolean,onSaved:() => void) {
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  async function save(body:object) {
    if (busy) return false
    setBusy(true);setError('')
    try {
      const response = await fetch(endpoint,{method:editing ? 'PATCH' : 'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
      if (response.ok) { onSaved();return true }
      setError(response.status === 404 || response.status === 409
        ? 'Akses, versi, atau status berubah. Program tidak dapat ditutup selama masih ada event terbuka. Perbarui daftar sebelum mencoba lagi.'
        : 'Data belum dapat disimpan.')
    } catch { setError('Hasil penyimpanan belum dapat dikonfirmasi. Periksa daftar sebelum mencoba lagi.') }
    finally { setBusy(false) }
    return false
  }
  return { busy,error,setError,save }
}

function ProgramEditor({ endpoint,item,onSaved }: { endpoint:string;item?:Program;onSaved:() => void }) {
  const [id,setId] = useState(() => crypto.randomUUID())
  const {busy,error,setError,save} = useSave(endpoint,Boolean(item),onSaved)
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const values = {name:fields.get('name'),description:fields.get('description')}
    const result = item ? poraProgramUpdate.safeParse({...values,version:item.version,status:fields.get('status')})
      : poraProgramCreate.safeParse({...values,id})
    if (!result.success) { setError('Isi nama dan rincian program yang valid.');return }
    if (await save(result.data) && !item) { form.reset();setId(crypto.randomUUID()) }
  }
  return <form className="agenda-editor native-ops-form" onSubmit={submit}>
    {item && <h3>Ubah program</h3>}
    <fieldset disabled={busy} className="agenda-fields">
      <label className="agenda-span">Nama program<input name="name" required maxLength={160} defaultValue={item?.name} /></label>
      <label className="agenda-span">Rincian program<textarea name="description" maxLength={2000} rows={3} defaultValue={item?.description} /></label>
      {item && <StatusSelect status={item.status} />}
    </fieldset>
    {error && <p role="alert">{error}</p>}
    <button type="submit" className="agenda-primary" disabled={busy}>Simpan program</button>
  </form>
}

const localValue = (instant?:string) => {
  if (!instant) return ''
  const date = new Date(instant)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0,-1)
}
const utcValue = (value:FormDataEntryValue | null) => {
  const timestamp = typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : ''
}
function EventEditor({ endpoint,programId,item,onSaved }: {endpoint:string;programId:string;item?:Event;onSaved:() => void}) {
  const [id,setId] = useState(() => crypto.randomUUID())
  const {busy,error,setError,save} = useSave(endpoint,Boolean(item),onSaved)
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const fields = {name:data.get('name'),description:data.get('description'),venue:data.get('venue'),
      startsAt:utcValue(data.get('startsAt')),endsAt:utcValue(data.get('endsAt')),locationId:data.get('locationId') || null}
    const result = item ? poraEventUpdate.safeParse({...fields,version:item.version,status:data.get('status')})
      : poraEventCreate.safeParse({...fields,id,programId})
    if (!result.success) { setError('Isi nama event dan waktu selesai setelah waktu mulai.');return }
    if (await save(result.data) && !item) { form.reset();setId(crypto.randomUUID()) }
  }
  return <form className="agenda-editor native-ops-form" onSubmit={submit}>
    {item && <h3>Ubah event</h3>}
    <fieldset disabled={busy} className="agenda-fields">
      <label className="agenda-span">Nama event<input name="name" required maxLength={160} defaultValue={item?.name} /></label>
      <label>Mulai (waktu perangkat)<input name="startsAt" type="datetime-local" step="0.001" required defaultValue={localValue(item?.startsAt)} /></label>
      <label>Selesai (waktu perangkat)<input name="endsAt" type="datetime-local" step="0.001" required defaultValue={localValue(item?.endsAt)} /></label>
      <label className="agenda-span">Lokasi<input name="venue" maxLength={160} defaultValue={item?.venue} /></label>
      <label className="agenda-span">Lokasi peta sintetis<select name="locationId" defaultValue={item?.locationId ?? ''}>
        <option value="">Tanpa lokasi peta</option>
        {Object.entries(poraLocations).map(([id, location]) => <option value={id} key={id}>{location.name}</option>)}
      </select></label>
      <label className="agenda-span">Rincian event<textarea name="description" rows={3} maxLength={2000} defaultValue={item?.description} /></label>
      {item && <StatusSelect status={item.status} closesAccess />}
    </fieldset>
    {error && <p role="alert">{error}</p>}
    <button type="submit" className="agenda-primary" disabled={busy}>Simpan event</button>
  </form>
}
