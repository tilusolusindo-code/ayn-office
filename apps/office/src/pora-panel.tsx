import { poraEventCreate, poraEventsPage, poraEventUpdate, poraPath, poraProgramCreate, poraProgramsPage, poraProgramUpdate } from '@ayn/contracts'
import type { PoraEventsPage, PoraProgramsPage, PoraStatus } from '@ayn/contracts'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'

type Program = PoraProgramsPage['entries'][number]
type Event = PoraEventsPage['entries'][number]
const statuses: Record<PoraStatus, string> = { planned:'Direncanakan', active:'Berjalan', completed:'Selesai', cancelled:'Dibatalkan' }
const isOpen = (status: PoraStatus) => status === 'planned' || status === 'active'
const managerRoles = ['owner','assistant']
const eventRoles = ['event_lead','division_lead','member']
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle:'medium',timeStyle:'short' })

export function PoraPanel({ mandates }: { mandates: AccessMandate[] }) {
  const [open,setOpen] = useState(false)
  const [selection,setSelection] = useState('')
  const candidates = mandates.filter((item) => managerRoles.includes(item.role) || eventRoles.includes(item.role))
  const mandate = candidates.find(({id}) => id === selection) ?? candidates[0]
  if (!mandate) return null
  return <section className="agenda-panel" aria-labelledby="pora-title">
    <div className="agenda-heading">
      <h2 id="pora-title">PORA Office</h2>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Tutup PORA Office' : 'Buka PORA Office'}</button>
    </div>
    {open && <div className="mt-4 grid gap-4">
      <label>Mandat PORA<select value={mandate.id} onChange={(event) => setSelection(event.target.value)}>
        {candidates.map((item) => <option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
      </select></label>
      <PoraWorkspace key={mandate.id} base={poraPath(mandate.id)} manager={managerRoles.includes(mandate.role)} />
    </div>}
  </section>
}

function usePage<T>(endpoint: string, schema: { parse(value: unknown): T }) {
  const [page,setPage] = useState<T>()
  const [loading,setLoading] = useState(true)
  const [error,setError] = useState('')
  const [revision,setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      try {
        const response = await fetch(endpoint,{cache:'no-store',signal:controller.signal})
        if (!response.ok) throw new Error('PORA unavailable')
        const result = schema.parse(await response.json())
        if (!controller.signal.aborted) { setPage(result); setError('') }
      } catch {
        if (!controller.signal.aborted) { setPage(undefined); setError('Data PORA tidak dapat dimuat. Periksa akses mandat.') }
      } finally { if (!controller.signal.aborted) setLoading(false) }
    })()
    return () => controller.abort()
  },[endpoint,schema,revision])
  return { page,loading,error,refresh:() => { setLoading(true); setRevision((value) => value + 1) } }
}

function PoraWorkspace({ base,manager }: { base:string; manager:boolean }) {
  return manager ? <Programs base={base} /> : <Events base={base} />
}

function Programs({ base }: { base:string }) {
  const [after,setAfter] = useState<string>()
  const [selected,setSelected] = useState('')
  const [editing,setEditing] = useState('')
  const {page,loading,error,refresh} = usePage(base + '/programs' + (after ? '?after=' + after : ''),poraProgramsPage)
  const program = page?.entries.find(({id}) => id === selected)
  function move(cursor?: string) {
    setEditing(''); setSelected('')
    if (cursor === after) refresh()
    else { setAfter(cursor); refresh() }
  }
  return <>
    <div className="agenda-heading">
      <h3 className="font-semibold">Program</h3>
      <button type="button" disabled={loading} onClick={() => move()}>Perbarui program</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Memuat program…</p>}
    {!loading && page && <>
      <ProgramEditor endpoint={base + '/programs'} onSaved={() => move()} />
      <ul className="agenda-list">
        {page.entries.length === 0 && <li>Belum ada program.</li>}
        {page.entries.map((item) => <li key={item.id} className="agenda-item">
          <div className="w-full">
            <h4 className="font-semibold">{item.name}</h4>
            <p>{statuses[item.status]}</p>
            {item.description && <p className="agenda-notes">{item.description}</p>}
            <div className="agenda-actions flex flex-wrap gap-2">
              <button type="button" aria-pressed={selected === item.id} onClick={() => setSelected(item.id)}>Lihat event program</button>
              {isOpen(item.status) && <button type="button" onClick={() => setEditing(editing === item.id ? '' : item.id)}>{editing === item.id ? 'Tutup editor' : 'Ubah program'}</button>}
            </div>
            {editing === item.id && <ProgramEditor key={item.version} endpoint={base + '/programs/' + item.id} item={item}
              onSaved={() => { setEditing(''); refresh() }} />}
          </div>
        </li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        {after && <button type="button" onClick={() => move()}>Program halaman awal</button>}
        {page.next && <button type="button" onClick={() => move(page.next!)}>Program berikutnya</button>}
      </div>
      {program && <button type="button" onClick={() => setSelected('')}>Tampilkan semua event</button>}
      <Events key={program?.id ?? 'all'} base={base} program={program} />
    </>}
  </>
}

function Events({ base,program }: {base:string;program?:Program}) {
  const [after,setAfter] = useState<string>()
  const [editing,setEditing] = useState('')
  const params = new URLSearchParams()
  if (program) params.set('programId',program.id)
  if (after) params.set('after',after)
  const endpoint = base + '/events'
  const {page,loading,error,refresh} = usePage(endpoint + '?' + params,poraEventsPage)
  function move(cursor?: string) { setAfter(cursor); setEditing(''); refresh() }
  return <section aria-label="Event administratif">
    <div className="agenda-heading">
      <h3 className="font-semibold">{program ? 'Event · ' + program.name : 'Event administratif'}</h3>
      <button type="button" disabled={loading} onClick={() => move()}>Perbarui event</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Memuat event…</p>}
    {!loading && page && <>
      {page.canManage && (program && isOpen(program.status) ?
        <EventEditor endpoint={endpoint} programId={program.id} onSaved={() => move()} />
        : !program && <p>Pilih program untuk membuat event.</p>)}
      <ul className="agenda-list">
        {page.entries.length === 0 && <li>Belum ada event administratif pada cakupan ini.</li>}
        {page.entries.map((item) => <li key={item.id} className="agenda-item">
          <div className="w-full">
            <h4 className="font-semibold">{item.name}</h4>
            <p>{item.programName} · {statuses[item.status]}</p>
            <p><time dateTime={item.startsAt}>{dateTime.format(new Date(item.startsAt))}</time> – <time dateTime={item.endsAt}>{dateTime.format(new Date(item.endsAt))}</time></p>
            {item.venue && <p>{item.venue}</p>}
            {item.description && <p className="agenda-notes">{item.description}</p>}
            {page.canManage && isOpen(item.status) && isOpen(item.programStatus) && <button type="button" onClick={() => setEditing(editing === item.id ? '' : item.id)}>{editing === item.id ? 'Tutup editor' : 'Ubah event'}</button>}
            {editing === item.id && <EventEditor key={item.version} endpoint={endpoint + '/' + item.id} programId={item.programId} item={item}
              onSaved={() => { setEditing(''); refresh() }} />}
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

function StatusSelect({ status }: { status:PoraStatus }) {
  const options: PoraStatus[] = status === 'planned' ? ['planned','active','cancelled'] : ['active','completed','cancelled']
  const [choice,setChoice] = useState(status)
  return <div className="agenda-span grid gap-2">
    <label>Status<select name="status" value={choice} onChange={(event) => setChoice(event.target.value as PoraStatus)}>
      {options.map((value) => <option value={value} key={value}>{statuses[value]}</option>)}
    </select></label>
    {!isOpen(choice) && <label className="!flex items-start gap-2">
      <input type="checkbox" required className="!w-auto !min-h-0 mt-1" />
      <span>Saya memahami status akhir tidak dapat dibuka kembali dan tidak otomatis mencabut mandat atau undangan.</span>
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
  return <form className="agenda-editor" onSubmit={submit}>
    <h3>{item ? 'Ubah program' : 'Buat program'}</h3>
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
      startsAt:utcValue(data.get('startsAt')),endsAt:utcValue(data.get('endsAt'))}
    const result = item ? poraEventUpdate.safeParse({...fields,version:item.version,status:data.get('status')})
      : poraEventCreate.safeParse({...fields,id,programId})
    if (!result.success) { setError('Isi nama event dan waktu selesai setelah waktu mulai.');return }
    if (await save(result.data) && !item) { form.reset();setId(crypto.randomUUID()) }
  }
  return <form className="agenda-editor" onSubmit={submit}>
    <h3>{item ? 'Ubah event' : 'Buat event'}</h3>
    <fieldset disabled={busy} className="agenda-fields">
      <label className="agenda-span">Nama event<input name="name" required maxLength={160} defaultValue={item?.name} /></label>
      <label>Mulai (waktu perangkat)<input name="startsAt" type="datetime-local" step="0.001" required defaultValue={localValue(item?.startsAt)} /></label>
      <label>Selesai (waktu perangkat)<input name="endsAt" type="datetime-local" step="0.001" required defaultValue={localValue(item?.endsAt)} /></label>
      <label className="agenda-span">Lokasi<input name="venue" maxLength={160} defaultValue={item?.venue} /></label>
      <label className="agenda-span">Rincian event<textarea name="description" rows={3} maxLength={2000} defaultValue={item?.description} /></label>
      {item && <StatusSelect status={item.status} />}
    </fieldset>
    {error && <p role="alert">{error}</p>}
    <button type="submit" className="agenda-primary" disabled={busy}>Simpan event</button>
  </form>
}
