import { NativeSheet } from './native-ui'
import { financeEvents, financePath, reimbursementCreate, reimbursementPage } from '@ayn/contracts'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'
import { FinanceProofPanel } from './finance-proof'
import { useOfficePage } from './office-page'

const status = {pending:'Menunggu persetujuan',approved:'Disetujui, menunggu pembayaran',rejected:'Ditolak',reconciled:'Pembayaran tercatat'}
const rupiah = new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0})

export function ReimbursementPanel({mandates}:{mandates:AccessMandate[]}) {
  const allowed = mandates.filter(({role})=>role==='assistant'||role==='owner'||role==='treasurer')
  const [open,setOpen] = useState(false)
  const [selected,setSelected] = useState('')
  const active = allowed.find(({id})=>id===selected)??allowed[0]
  if (!active) return null
  return <section className="agenda-panel office-module" aria-labelledby="reimbursement-title">
    <div className="agenda-heading">
      <h2 id="reimbursement-title">Penggantian biaya</h2>
      <button type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Tutup penggantian biaya':'Buka penggantian biaya'}</button>
    </div>
    {open && <>
      {allowed.length>1 && <label>Mandat pengajuan<select value={active.id} onChange={(event)=>setSelected(event.target.value)}>
        {allowed.map((item)=><option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
      </select></label>}
      <Claims key={active.id} base={financePath(active.id)} />
    </>}
  </section>
}

function Claims({base}:{base:string}) {
  const [after,setAfter] = useState<string>()
  const [eventAfter,setEventAfter] = useState<string>()
  const [eventId,setEventId] = useState('')
  const [creating,setCreating] = useState(false)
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

  return <>
    {page && <button type="button" className="agenda-primary" disabled={loading||busy} onClick={()=>{setNotice('');setCreating(true)}}>Buat pengajuan</button>}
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
    <button type="button" disabled={loading||busy} onClick={()=>{setAfter(undefined);refresh()}}>Perbarui pengajuan saya</button>
    {!creating && notice && <p role="status">{notice}</p>}
    {(error||(!creating&&events.error)) && <p role="alert">{error||events.error}</p>}
    {loading && <p role="status">Memuat pengajuan…</p>}
    {!loading && page && <>
      {!page.entries.length && <p>Belum ada pengajuan.</p>}
      <ul className="agenda-list">{page.entries.map((entry)=><li key={entry.id} className="agenda-item"><div>
        <h3>{entry.memo}</h3>
        <p>{entry.eventName??'Organisasi'} · {rupiah.format(entry.amountIdr)} · {status[entry.status]}</p>
        {entry.paidOn && <p>Dibayar pada {entry.paidOn}</p>}
        {entry.note && <p>{entry.note}</p>}
        <FinanceProofPanel endpoint={base+'/entries/'+entry.id+'/proof'} />
      </div></li>)}</ul>
      {page.next && <button type="button" onClick={()=>{setAfter(page.next!);refresh()}}>Pengajuan berikutnya</button>}
    </>}
  </>
}
