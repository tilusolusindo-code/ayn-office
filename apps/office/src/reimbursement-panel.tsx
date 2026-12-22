import {OfficeIcon} from './office-icon'
import './premium-money.css'
import { NativeSheet } from './native-ui'
import { DeskState } from './desk-system'
import './desk-registers.css'
import { financeEvents, financePath, reimbursementCreate, reimbursementPage } from '@ayn/contracts'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'
import { FinanceProofPanel } from './finance-proof'
import { useOfficePage } from './office-page'

const status = {pending:'Menunggu persetujuan',approved:'Disetujui, menunggu pembayaran',rejected:'Ditolak',reconciled:'Pembayaran tercatat'}
const rupiah = new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0})

export function ReimbursementPanel({mandates,active:visible}:{mandates:AccessMandate[];active?:boolean}) {
  const allowed = mandates.filter(({role})=>role==='assistant'||role==='owner'||role==='treasurer')
  const [selected,setSelected] = useState('')
  const active = allowed.find(({id})=>id===selected)??allowed[0]
  if (!active) return null
  return <section className="agenda-panel office-module office-register desk-page desk-register-page money-page" aria-labelledby="reimbursement-title">
    <header className="money-header"><h2 id="reimbursement-title">Penggantian biaya</h2></header>
    {visible!==false&&<div className="money-body">
      {allowed.length>1 && <label>Mandat pengajuan<select value={active.id} onChange={(event)=>setSelected(event.target.value)}>
        {allowed.map((item)=><option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
      </select></label>}
      <Claims key={active.id} base={financePath(active.id)} />
    </div>}
  </section>
}

function Claims({base}:{base:string}) {
  const [after,setAfter] = useState<string>()
  const [eventAfter,setEventAfter] = useState<string>()
  const [eventId,setEventId] = useState('')
  const [creating,setCreating] = useState(false)
  const [activeClaim,setActiveClaim]=useState('')
  const [filter,setFilter]=useState<'all'|'active'|'closed'>('all')
  const [id,setId] = useState(()=>crypto.randomUUID())
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState('')
  const endpoint = base+'/reimbursements'
  const {page,loading,error,refresh} = useOfficePage(endpoint+(after?'?after='+after:''),reimbursementPage)
  const events = useOfficePage(endpoint+'/events'+(eventAfter?'?after='+eventAfter:''),financeEvents)

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setNotice('')
    const form = event.currentTarget
    const data = new FormData(form)
    const input = reimbursementCreate.safeParse({id,eventId:eventId||null,amountIdr:Number(data.get('amount')),
      occurredOn:data.get('date'),memo:data.get('memo')})
    if (!input.success) {setNotice('Isi tanggal, biaya rupiah bulat, dan keterangan.');return}
    setBusy(true)
    try {
      const response = await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input.data)})
      if (!response.ok) {setNotice('Pengajuan belum tersimpan. Periksa event dan mandat aktif.');return}
      setNotice('Penggantian biaya diajukan.')
      setCreating(false)
      form.reset()
      setId(crypto.randomUUID())
      setEventId('')
      setAfter(undefined)
      refresh()
    } catch {setNotice('Hasil belum dikonfirmasi. Coba lagi dengan pengajuan yang sama.')}
    finally {setBusy(false)}
  }

  const entries=page?.entries??[]
  const active=entries.filter(entry=>entry.status==='pending'||entry.status==='approved')
  const closed=entries.filter(entry=>entry.status==='reconciled'||entry.status==='rejected')
  const visibleEntries=filter==='all'?entries:filter==='active'?active:closed
  const current=entries.find(entry=>entry.id===activeClaim)
  return <>
    <header className="money-feed-header"><h3>Pengajuan saya</h3>
      <div className="money-inline">
        <button className="money-refresh" type="button" aria-label="Perbarui pengajuan saya" disabled={loading||busy} onClick={()=>{setAfter(undefined);refresh()}}><OfficeIcon name="refresh"/></button>
        {page&&<button type="button" className="agenda-primary money-add" disabled={loading||busy} onClick={()=>{setNotice('');setCreating(true)}}><OfficeIcon name="plus"/>Buat pengajuan</button>}
      </div>
    </header>
    {page && <NativeSheet open={creating} title="Buat pengajuan" onClose={()=>{if(!busy){setCreating(false);setNotice('')}}}>
    <form className="agenda-editor" onSubmit={submit}>
      {notice && <p role="status">{notice}</p>}
      {events.error && <p role="alert">{events.error}</p>}
      <fieldset className="agenda-fields" disabled={busy||loading||!page}>
        <label>Lingkup penggantian<select value={eventId} onChange={(event)=>setEventId(event.target.value)} disabled={events.loading}>
          <option value="">Organisasi</option>
          {events.page?.entries.map((event)=><option key={event.id} value={event.id}>{event.name}</option>)}
        </select></label>
        {eventAfter && <button type="button" disabled={events.loading} onClick={()=>{setEventId('');setEventAfter(undefined);events.refresh()}}>Event halaman awal</button>}
        {events.page?.next && <button type="button" disabled={events.loading} onClick={()=>{setEventId('');setEventAfter(events.page!.next!);events.refresh()}}>Event berikutnya</button>}
        <label>Jumlah penggantian (Rp)<input name="amount" type="number" min={1} max={1_000_000_000_000} step={1} required /></label>
        <label>Tanggal biaya<input name="date" type="date" required /></label>
        <label>Keterangan biaya<input name="memo" maxLength={200} required /></label>
      </fieldset>
      <button className="agenda-primary" type="submit" disabled={busy||loading||!page}>Ajukan penggantian biaya</button>
    </form>
    </NativeSheet>}
    {!creating && notice && <p role="status">{notice}</p>}
    {error && <DeskState kind="error" title="Pengajuan belum dapat dimuat" detail={error} action="Coba lagi" onAction={refresh}/>}
    {loading && <DeskState kind="loading" title="Memuat pengajuan"/>}
    {!loading && page && <>
      <div className="money-segments" role="group" aria-label="Status pengajuan pada halaman ini">
        <button type="button" aria-pressed={filter==='all'} onClick={()=>setFilter('all')}>Semua</button>
        <button type="button" aria-pressed={filter==='active'} onClick={()=>setFilter('active')}>Diproses <small>{active.length}</small></button>
        <button type="button" aria-pressed={filter==='closed'} onClick={()=>setFilter('closed')}>Selesai <small>{closed.length}</small></button>
      </div>
      <section className="money-feed" aria-label="Daftar pengajuan">
        {!visibleEntries.length&&<DeskState kind="empty" title={entries.length?'Tidak ada pengajuan dengan status ini.':'Belum ada pengajuan.'}/>}
        <ul className="register-native-list money-rows">{visibleEntries.map(entry=><li key={entry.id}>
          <button type="button" className="register-native-row" onClick={()=>setActiveClaim(entry.id)}>
            <span className="register-row-icon"><OfficeIcon name="approval"/></span>
            <span className="register-row-title"><strong>{entry.memo}</strong><small>{entry.eventName??'Organisasi'} · <time dateTime={entry.occurredOn}>{entry.occurredOn}</time></small><small data-claim-status={entry.status}>{status[entry.status]}</small></span>
            <span className="register-row-end"><strong>{rupiah.format(entry.amountIdr)}</strong></span>
          </button></li>)}</ul>
        {page.next&&<button className="money-link" type="button" onClick={()=>{setActiveClaim('');setAfter(page.next!);refresh()}}>Pengajuan berikutnya</button>}
      </section>

    </>}
    {current && <NativeSheet open title={current.memo} eyebrow="Detail penggantian" onClose={()=>setActiveClaim('')}>
      <div className="register-detail-kpi"><p>{current.eventName??'Organisasi'} · {current.occurredOn}</p><strong>{rupiah.format(current.amountIdr)}</strong><p>{status[current.status]}</p></div>
      {current.paidOn && <p>Dibayar pada {current.paidOn}</p>}
      {current.note && <p>{current.note}</p>}
      <FinanceProofPanel endpoint={base+'/entries/'+current.id+'/proof'} />
    </NativeSheet>}
  </>
}
