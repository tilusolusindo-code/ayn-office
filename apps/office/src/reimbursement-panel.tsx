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
  const [expanded,setExpanded] = useState<boolean>()
  const open=expanded??visible??false
  const [selected,setSelected] = useState('')
  const active = allowed.find(({id})=>id===selected)??allowed[0]
  if (!active) return null
  return <section className="agenda-panel office-module office-register desk-page desk-register-page" aria-labelledby="reimbursement-title">
    <header className="desk-page-header">
      <div><p className="desk-page-kicker">Keuangan / Penggantian biaya</p><h2 id="reimbursement-title">Penggantian biaya</h2><p className="register-intro">Ikuti status pengajuan, lengkapi bukti, dan lihat pembayaran yang tercatat.</p></div>
      <button type="button" aria-expanded={open} onClick={()=>setExpanded(!open)}>{open?'Tutup penggantian biaya':'Buka penggantian biaya'}</button>
    </header>
    {open && visible!==false && <div className="desk-register-body">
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
  const awaiting=entries.filter(entry=>entry.status==='pending').length
  const payment=entries.filter(entry=>entry.status==='approved').length
  const paid=entries.filter(entry=>entry.status==='reconciled').length
  const current=entries.find(entry=>entry.id===activeClaim)
  return <>
    <div className="desk-register-heading">
      <div><p className="desk-label">Pengajuan saya</p><h3>Alur penggantian</h3></div>
      <div className="desk-toolbar">
        {page && <button type="button" className="agenda-primary" disabled={loading||busy} onClick={()=>{setNotice('');setCreating(true)}}>Buat pengajuan</button>}
        <button type="button" disabled={loading||busy} onClick={()=>{setAfter(undefined);refresh()}}>Perbarui pengajuan saya</button>
      </div>
    </div>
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
      <dl className="register-totals desk-claim-summary" aria-label="Status pengajuan pada halaman ini">
        <div className="register-stat register-primary" data-tone="assigned"><dt>Menunggu keputusan</dt><dd>{awaiting}</dd></div>
        <div className="register-stat"><dt>Menunggu pembayaran</dt><dd>{payment}</dd></div>
        <div className="register-stat" data-tone="income"><dt>Pembayaran tercatat</dt><dd>{paid}</dd></div>
      </dl>
      <section className="desk-record-panel" aria-label="Daftar pengajuan">
        <div className="desk-register-heading"><div><h3>Daftar pengajuan</h3><p className="register-meta">Ringkasan mengikuti pengajuan yang tampil pada halaman ini.</p></div></div>
        {!entries.length && <DeskState kind="empty" title="Belum ada pengajuan." detail="Buat pengajuan untuk biaya yang sudah dikeluarkan."/>}
        <ul className="register-native-list desk-worklist">{entries.map((entry)=><li key={entry.id}>
          <button className="register-native-row" type="button" onClick={()=>setActiveClaim(entry.id)}>
            <span className="register-row-icon" aria-hidden="true">↗</span>
            <span className="register-row-title"><strong>{entry.memo}</strong><small>{entry.eventName??'Organisasi'} · {entry.occurredOn}</small></span>
            <span className="register-row-end"><strong>{rupiah.format(entry.amountIdr)}</strong><small className="workspace-status" data-status={entry.status}>{status[entry.status]}</small></span>
          </button></li>)}</ul>
        {page.next && <button type="button" onClick={()=>{setActiveClaim('');setAfter(page.next!);refresh()}}>Pengajuan berikutnya</button>}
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
