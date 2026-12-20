import {OfficeIcon} from './office-icon'
import './premium-money.css'
import { FinanceProofPanel } from './finance-proof'
import { budgetCreate, budgetDecision, budgetPage, cashExport, financeBook, financeDecision, financeEvents, financePage, financePath, financeScopeOptions, ledgerEntryCreate } from '@ayn/contracts'
import type { BudgetPage, BudgetScope, FinanceBook, FinancePage } from '@ayn/contracts'
import { lazy, Suspense, useState } from 'react'
import type { FormEvent } from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'
import { useOfficePage } from './office-page'
import { NativeSheet, NativeState } from './native-ui'
import './office-register.css'
import './desk-registers.css'

const AnnualCashPanel=lazy(()=>import('./annual-cash-panel').then(module=>({default:module.AnnualCashPanel})))
const rupiah = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })
const statuses = { pending: 'Menunggu persetujuan', approved: 'Disetujui', rejected: 'Ditolak', reconciled: 'Direkonsiliasi' }
const actions = { approve: 'Setujui', reject: 'Tolak', reconcile: 'Cocokkan bukti' }
const bookLabels:Record<FinanceBook,string> = {organization:'Organisasi dan event',personal:'Pribadi',merchandise:'Merchandise',aid:'Dana bantuan'}
type Entry = FinancePage['entries'][number]

export function FinancePanel({ mandates, active: visible }: { mandates: AccessMandate[]; active?:boolean }) {
  const allowed = mandates.filter((item) => item.role === 'owner' || item.role === 'treasurer')
  const [selected, setSelected] = useState('')
  const active = allowed.find(({ id }) => id === selected) ?? allowed[0]
  if (!active) return null
  return <section className="agenda-panel office-module office-register desk-page desk-register-page money-page" aria-labelledby="finance-title">
    <header className="money-header"><h2 id="finance-title">Keuangan</h2></header>
    {visible!==false&&<div className="money-body">
      {allowed.length > 1 && <label>Mandat keuangan<select value={active.id} onChange={(event) => setSelected(event.target.value)}>
        {allowed.map((item) => <option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
      </select></label>}
      <FinanceBooks key={active.id} endpoint={financePath(active.id)} canUsePersonal={active.role==='owner'} />
      {!active.eventId&&!active.divisionId&&<Suspense fallback={null}>
        <AnnualCashPanel workspaceId={active.workspaceId} mandateId={active.id}/>
      </Suspense>}
    </div>}
  </section>
}

function FinanceBooks({endpoint,canUsePersonal}:{endpoint:string;canUsePersonal:boolean}) {
  const [book,setBook] = useState<FinanceBook>('organization')
  const [scopeOpen,setScopeOpen] = useState(false)
  const [selected, setSelected] = useState('')
  const [budgetOpen, setBudgetOpen] = useState(false)
  const [after, setAfter] = useState<string>()
  const { page, loading, error, refresh } = useOfficePage(endpoint + '/events' + (after ? '?' + new URLSearchParams({ after }) : ''), financeEvents)
  const organization = book==='organization'
  const currentBook=organization?(selected?(page?.entries.find(entry=>entry.id===selected)?.name??'Event terpilih'):'Organisasi'):bookLabels[book]
  return <>
    <NativeSheet open={scopeOpen} onClose={()=>setScopeOpen(false)} title="Pilih buku kas" eyebrow="Keuangan">
    <div className="register-toolbar register-scope-fields desk-toolbar desk-register-scope">
    <label>Jenis buku kas<select value={book} onChange={(event)=>{
      const next=financeBook.safeParse(event.target.value)
      if (next.success) {setBook(next.data);setSelected('');setBudgetOpen(false)}
    }}>
      {financeBook.options.filter((option)=>option!=='personal'||canUsePersonal).map((option)=>
        <option key={option} value={option}>{bookLabels[option]}</option>)}
    </select></label>
    {organization && <>
    <label>Buku kas<select value={selected} onChange={(event) => setSelected(event.target.value)}>
      <option value="">Organisasi</option>
      {page?.entries.map((entry) => <option value={entry.id} key={entry.id}>{entry.name}</option>)}
    </select></label>
    {loading && <p role="status" className="register-meta">Memuat pilihan event…</p>}
    {error && <div className="register-state"><p role="alert">Pilihan event tidak dapat dimuat. Buku kas organisasi tetap dapat dibuka.</p><button type="button" onClick={refresh}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Muat ulang event</span></button></div>}
    {page?.next && <button type="button" disabled={loading} onClick={() => { setSelected(''); setAfter(page.next!); refresh() }}>Event berikutnya</button>}
    {after && <button type="button" disabled={loading} onClick={() => { setSelected(''); setAfter(undefined); refresh() }}>Event halaman awal</button>}
    </>}
    </div>
    <button className="agenda-primary" type="button" onClick={()=>setScopeOpen(false)}>Selesai memilih</button>
    </NativeSheet>
    <CashBook key={book+':'+selected} base={endpoint} eventId={selected||null} book={book} currentBook={currentBook}
      chooseBook={()=>{setScopeOpen(true);refresh()}}
      toggleBudget={organization?()=>{if(!budgetOpen)window.requestAnimationFrame(()=>document.getElementById('money-budget-title')?.focus());setBudgetOpen(!budgetOpen)}:undefined} budgetOpen={budgetOpen}/>
    {organization&&budgetOpen&&<section id="money-budget" className="money-budget" aria-labelledby="money-budget-title">
      <div className="money-feed-header"><h3 id="money-budget-title" tabIndex={-1}>Rencana anggaran biaya</h3><button type="button" className="money-refresh" aria-label="Tutup RAB" onClick={()=>{setBudgetOpen(false);document.getElementById('money-rab-button')?.focus()}}><OfficeIcon name="close"/></button></div>
      <BudgetWorkspace key={selected} base={endpoint} eventId={selected||null}/>
    </section>}

  </>
}

function ScopePicker({base,eventId,label,empty,selected,onSelect}: {
  base:string;eventId:string|null;label:string;empty:string;selected:string;onSelect:(value:string)=>void
}) {
  const [after,setAfter] = useState<string>()
  const params = new URLSearchParams()
  if (eventId) params.set('eventId',eventId)
  if (after) params.set('after',after)
  const {page,loading,error,refresh} = useOfficePage(base+'/budget-scopes?'+params,financeScopeOptions)
  function move(next?:string) {
    setAfter(next)
    onSelect('')
    refresh()
  }
  return <div>
    <label>{label}<select value={selected} disabled={loading||Boolean(error)} onChange={(event)=>onSelect(event.target.value)}>
      <option value="">{empty}</option>
      {page?.entries.map((entry)=><option key={entry.id} value={entry.id}>{entry.name}</option>)}
    </select></label>
    {after && <button type="button" disabled={loading} onClick={()=>move()}>Pilihan halaman awal</button>}
    {page?.next && <button type="button" disabled={loading} onClick={()=>move(page.next!)}>Pilihan berikutnya</button>}
    {loading && <p role="status" className="register-meta">Memuat pilihan lingkup…</p>}
    {error && <div className="register-state"><p role="alert">{error}</p><button type="button" onClick={refresh}>Coba lagi</button></div>}
  </div>
}

function BudgetWorkspace({base,eventId}:{base:string;eventId:string|null}) {
  const [selected,setSelected] = useState('')
  const scope:BudgetScope = eventId?{eventId,divisionId:selected||null}:{programId:selected||null}
  return <>
    <ScopePicker base={base} eventId={eventId} selected={selected} onSelect={setSelected}
      label={eventId?'Lingkup divisi RAB':'Lingkup program RAB'} empty={eventId?'Keseluruhan event':'Organisasi'} />
    <BudgetBook key={selected} endpoint={base+'/budgets'} scope={scope} />
  </>
}

function BudgetBook({ endpoint,scope }: { endpoint:string;scope:BudgetScope }) {
  const [after, setAfter] = useState<string>()
  const [draft, setDraft] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [rejecting, setRejecting] = useState('')
  const [newBudget,setNewBudget]=useState(false)
  const params = new URLSearchParams()
  if (scope.eventId) params.set('eventId',scope.eventId)
  if (scope.programId) params.set('programId',scope.programId)
  if (scope.divisionId) params.set('divisionId',scope.divisionId)
  if (after) params.set('after',after)
  const { page, loading, error, refresh } = useOfficePage(endpoint + '?' + params,budgetPage)

  async function save(path: string, method: 'POST' | 'PATCH', body: object) {
    if (busy) return false
    setBusy(true)
    setFailure('')
    try {
      const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      if (response.ok) return true
      setFailure('RAB belum tersimpan. Periksa izin, versi dan status anggaran.')
      if (response.status === 409) refresh()
    } catch { setFailure('Hasil penyimpanan belum dapat dikonfirmasi. Perbarui RAB.') }
    finally { setBusy(false) }
    return false
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const input = budgetCreate.safeParse({ id:draft,...scope,label:fields.get('label'),
      quantity:Number(fields.get('quantity')),unitPriceIdr:Number(fields.get('unitPriceIdr')) })
    if (!input.success) { setFailure('Periksa uraian, kuantitas, dan harga satuan.'); return }
    if (await save(endpoint,'POST',input.data)) {
      form.reset()
      setDraft(crypto.randomUUID())
      setNewBudget(false)
      setAfter(undefined)
      refresh()
    }
  }

  async function decide(entry: BudgetPage['entries'][number], action: 'approve' | 'reject', note: unknown = '') {
    const input = budgetDecision.safeParse({ action,version:entry.version,note })
    if (!input.success) { setFailure('Isi alasan penolakan.'); return }
    if (await save(endpoint + '/' + entry.id,'PATCH',input.data)) {
      setRejecting('')
      refresh()
    }
  }

  async function download() {
    setBusy(true)
    setFailure('')
    try {
      const response = await fetch(endpoint+'/export',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(scope)})
      if (!response.ok || !response.headers.get('Content-Type')?.startsWith('text/csv')) {
        setFailure(response.status===422?'Ekspor melebihi 1.000 baris.':'Unduhan gagal. Periksa akses RAB.')
        return
      }
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = 'rab.csv'
      link.click()
      window.setTimeout(()=>URL.revokeObjectURL(url),1000)
    } catch {setFailure('Unduhan gagal. Coba lagi.')}
    finally {setBusy(false)}
  }

  return <>
    <button type="button" disabled={busy || loading} onClick={() => { setAfter(undefined); setRejecting(''); refresh() }}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Perbarui RAB</span></button>
    {(failure || error) && <p role="alert">{failure || error}</p>}
    {loading && <p role="status">Memuat RAB…</p>}
    {page && !loading && <>
      <p>Anggaran disetujui {rupiah.format(BigInt(page.approvedBudget))} · Realisasi {rupiah.format(BigInt(page.actualExpense))}
        {' · '}Sisa {rupiah.format(BigInt(page.approvedBudget) - BigInt(page.actualExpense))}</p>
      <button type="button" disabled={busy} onClick={()=>void download()}>Unduh CSV RAB</button>
      <button type="button" className="agenda-primary" onClick={()=>{setFailure('');setNewBudget(true)}}>Tambah baris RAB</button>
      <NativeSheet open={newBudget} onClose={()=>{setNewBudget(false);setFailure('')}} title="Tambah baris RAB" eyebrow="Rencana anggaran biaya">
      <form className="native-register-form" onSubmit={submit}>
        <fieldset className="agenda-fields" disabled={busy}>
          <label className="agenda-span">Uraian anggaran<input name="label" maxLength={160} required /></label>
          <label>Kuantitas<input name="quantity" type="number" min={1} max={100_000} step={1} required /></label>
          <label>Harga satuan rupiah<input name="unitPriceIdr" type="number" min={1} max={1_000_000_000_000} step={1} required /></label>
        </fieldset>
        <button type="submit" className="agenda-primary" disabled={busy}>Ajukan baris RAB</button>
      </form>
        {failure && <p role="alert">{failure}</p>}
      </NativeSheet>
      {page.entries.length === 0 && <p className="register-state">Belum ada baris RAB pada lingkup ini. Ajukan baris pertama saat rincian biaya sudah tersedia.</p>}
      <ul className="agenda-list">{page.entries.map((entry) => <li className="agenda-item" key={entry.id}><div>
        <h4 className="font-semibold">{entry.label}</h4>
        <p>{entry.quantity} × {rupiah.format(entry.unitPriceIdr)} · {rupiah.format(entry.totalIdr)} · {statuses[entry.status]}</p>
        {entry.note && <p>{entry.note}</p>}
        {entry.canReview && <div className="agenda-actions">
          <button type="button" disabled={busy} onClick={() => void decide(entry,'approve')}>Setujui baris RAB</button>
          <button type="button" disabled={busy} onClick={() => setRejecting(entry.id)}>Tolak baris RAB</button>
        </div>}
        {entry.canReview && rejecting === entry.id && <form className="agenda-editor" onSubmit={(event) => {
          event.preventDefault()
          void decide(entry,'reject',new FormData(event.currentTarget).get('note'))
        }}>
          <label>Alasan penolakan RAB<input name="note" maxLength={1000} required /></label>
          <div className="agenda-actions">
            <button type="submit" disabled={busy}>Simpan penolakan RAB</button>
            <button type="button" disabled={busy} onClick={() => setRejecting('')}>Batal</button>
          </div>
        </form>}
      </div></li>)}</ul>
      {page.next && <button type="button" disabled={busy} onClick={() => { setAfter(page.next!); refresh() }}>Baris RAB berikutnya</button>}
    </>}
  </>
}

const ledgerDate=new Intl.DateTimeFormat('id-ID',{dateStyle:'long',timeZone:'UTC'})
function CashBook({base,eventId,book,currentBook,chooseBook,toggleBudget,budgetOpen}:{
  base:string;eventId:string|null;book:FinanceBook;currentBook:string;chooseBook:()=>void;toggleBudget?:()=>void;budgetOpen:boolean
}) {
  const endpoint = base+'/entries'
  const [divisionId,setDivisionId] = useState('')
  const [compose,setCompose]=useState(false)
  const [detailId,setDetailId]=useState('')
  const [entryFilter,setEntryFilter]=useState<'all'|'actionable'>('all')
  const [direction,setDirection] = useState<'income'|'expense'>('income')
  const [after, setAfter] = useState<string>()
  const [draft, setDraft] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const [review, setReview] = useState<{ entry: Entry; action: Entry['allowedActions'][number] }>()
  const params = new URLSearchParams({book})
  if (eventId) params.set('eventId',eventId)
  if (after) params.set('after',after)
  const { page, loading, error, refresh } = useOfficePage(endpoint + '?' + params, financePage)

  async function save(path: string, method: string, body: object) {
    if (busy) return false
    setBusy(true)
    setFailure('')
    setMessage('')
    try {
      const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      if (response.ok) return true
      setFailure('Perubahan belum tersimpan. Periksa izin, versi, dan status transaksi.')
      if (response.status === 409) refresh()
    } catch { setFailure('Hasil belum dapat dikonfirmasi. Perbarui buku kas.') }
    finally { setBusy(false) }
    return false
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const input = ledgerEntryCreate.safeParse({ id:draft,eventId,book,direction,divisionId:direction==='expense'?divisionId||null:null,
      amountIdr: Number(fields.get('amount')), occurredOn: fields.get('occurredOn'), memo: fields.get('memo') })
    if (!input.success) { setFailure('Isi nilai rupiah bulat positif, tanggal, dan keterangan.'); return }
    if (await save(endpoint,'POST',input.data)) {
      form.reset()
      setDirection('income')
      setDivisionId('')
      setDraft(crypto.randomUUID())
      setCompose(false)
      setAfter(undefined)
      setMessage(book==='personal'?'Catatan pribadi tersimpan.':'Transaksi diajukan.')
      refresh()
    }
  }

  async function decide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!review) return
    const fields = new FormData(event.currentTarget)
    const input = financeDecision.safeParse({ action: review.action, version: review.entry.version,
      note:fields.get('note'),paidOn:fields.get('paidOn')??undefined })
    if (!input.success) { setFailure('Isi alasan atau referensi bukti.'); return }
    if (await save(endpoint + '/' + review.entry.id,'PATCH',input.data)) {
      setReview(undefined)
      setMessage('Keputusan transaksi tersimpan.')
      refresh()
    }
  }

  const income = BigInt(page?.income??0)
  const expense = BigInt(page?.expense??0)
  const balance = income - expense
  const ordered = (page?.entries??[]).toSorted((left,right)=>right.occurredOn.localeCompare(left.occurredOn))

  const actionable=ordered.filter(item=>item.status==='pending'
    ?item.allowedActions.some(action=>action==='approve'||action==='reject')
    :item.status==='approved'&&item.allowedActions.includes('reconcile'))
  const visibleEntries=entryFilter==='actionable'?actionable:ordered
  const entry=page?.entries.find(item=>item.id===detailId)
  const closeDetail=()=>{setDetailId('');setReview(undefined);setFailure('')}
  const closeCompose=()=>{setCompose(false);setFailure('');setDirection('income');setDivisionId('')}

  const groups=new Map<string,Entry[]>()
  for(const item of visibleEntries) groups.set(item.occurredOn,[...(groups.get(item.occurredOn)??[]),item])

  return <div className="money-ledger">
    <section className="money-wallet" aria-label="Ringkasan kas">
      <button type="button" className="money-scope" onClick={chooseBook} aria-haspopup="dialog" aria-label={'Ganti buku kas: '+currentBook}><OfficeIcon name="wallet"/>{currentBook}<OfficeIcon name="arrow"/></button>
      {loading&&<NativeState kind="loading" title="Memuat buku kas"/>}
      {error&&<NativeState kind="error" title="Buku kas belum dapat dimuat" description={error} action="Coba lagi" onAction={refresh}/>}
      {page&&!loading&&!error&&<dl className="money-balance" aria-label="Saldo dan arus kas">
        <div className="money-available" data-negative={balance<0n}><dt>Saldo buku kas</dt><dd>{rupiah.format(balance)}</dd></div>
        <div><dt>Pemasukan</dt><dd>{rupiah.format(income)}</dd></div><div><dt>Pengeluaran</dt><dd>{rupiah.format(expense)}</dd></div>
      </dl>}
      <div className="money-quick">
        {page&&!loading&&!error&&<>
          <button className="money-shortcut" data-primary type="button" aria-label="Transaksi baru" onClick={()=>{setFailure('');setCompose(true)}}><span><OfficeIcon name="plus"/></span>Catat</button>
          <CashExportForm endpoint={endpoint+'/export'} eventId={eventId} book={book}/>
        </>}
        {toggleBudget&&<button id="money-rab-button" className="money-shortcut" type="button" aria-label={budgetOpen?'Sembunyikan RAB':'Buka RAB'} aria-expanded={budgetOpen} aria-controls={budgetOpen?'money-budget':undefined} onClick={toggleBudget}><span><OfficeIcon name="approval"/></span>RAB</button>}
      </div>
    </section>
    {message&&!entry&&<p role="status">{message}</p>}
    {failure&&!compose&&!entry&&<p role="alert">{failure}</p>}
    {page&&!loading&&!error&&<section className="money-feed" aria-labelledby="cash-recent-title">
      <header className="money-feed-header"><h3 id="cash-recent-title">{after||page.next?'Transaksi di halaman ini':'Transaksi terbaru'}</h3>
        <button className="money-refresh" type="button" aria-label="Perbarui buku kas" disabled={busy} onClick={()=>{setReview(undefined);setAfter(undefined);refresh()}}><OfficeIcon name="refresh"/></button>
      </header>
      <div className="money-segments money-segments--ledger" role="group" aria-label="Filter transaksi di halaman ini">
        <button type="button" aria-pressed={entryFilter==='all'} onClick={()=>setEntryFilter('all')}>Semua</button>
        <button type="button" aria-pressed={entryFilter==='actionable'} onClick={()=>setEntryFilter('actionable')}>Perlu tindakan ({actionable.length})</button>
      </div>
      {visibleEntries.length===0&&(entryFilter==='actionable'
        ?<NativeState kind="empty" title="Tidak ada tindakan di halaman ini" description="Saldo tetap mencakup seluruh buku kas."/>
        :<NativeState kind="empty" title="Belum ada transaksi pada buku kas ini" description="Gunakan Catat untuk menambah transaksi."/>)}
      {[...groups].map(([day,items])=><section className="money-day" key={day}>
        <h4><time dateTime={day}>{ledgerDate.format(new Date(day+'T00:00:00Z'))}</time></h4>
        <ul className="register-native-list money-rows" aria-label={'Transaksi '+day}>
          {items.map(item=><li key={item.id}><button type="button" className="register-native-row" onClick={()=>{setDetailId(item.id);setReview(undefined);setFailure('')}}>
            <span className="register-row-icon" data-flow={item.direction} aria-hidden="true"><OfficeIcon name={item.direction==='income'?'cashIn':'cashOut'}/></span>
            <span className="register-row-title"><strong>{item.memo}</strong><small>{item.book==='personal'?'Tercatat':statuses[item.status]}</small></span>
            <span className="register-row-end"><strong className="register-money" data-tone={item.direction}>{item.direction==='income'?'+':'−'}{rupiah.format(item.amountIdr)}</strong></span>
          </button></li>)}
        </ul>
      </section>)}
      {page.next&&<button className="money-link" type="button" disabled={busy} onClick={()=>{setAfter(page.next!);setReview(undefined);refresh()}}>Transaksi berikutnya</button>}
    </section>}
    <NativeSheet open={compose} onClose={closeCompose} title={book==='personal'?'Catat transaksi pribadi':'Ajukan transaksi'} eyebrow={bookLabels[book]} description="Masukkan tanggal, nilai rupiah, dan keterangan untuk buku kas ini.">
      <form className="native-register-form" onSubmit={submit}>
        <fieldset className="agenda-fields" disabled={busy}>
          <label>Jenis transaksi<select value={direction} onChange={(event)=>{setDirection(event.target.value==='expense'?'expense':'income');setDivisionId('')}}><option value="income">Pemasukan</option><option value="expense">Pengeluaran</option></select></label>
          {eventId && direction==='expense' && <ScopePicker base={base} eventId={eventId} selected={divisionId}
            onSelect={setDivisionId} label="Divisi pengeluaran" empty="Tanpa divisi" />}
          <label>Jumlah rupiah<input name="amount" type="number" required min={1} max={1_000_000_000_000} step={1} /></label>
          <label>Tanggal transaksi<input name="occurredOn" type="date" required /></label>
          <label>Keterangan transaksi<input name="memo" required maxLength={200} /></label>
        </fieldset>
        <button type="submit" className="agenda-primary" disabled={busy}>{book==='personal'?'Simpan catatan pribadi':'Ajukan transaksi'}</button>
      </form>
      {failure && <p role="alert">{failure}</p>}
    </NativeSheet>
    {entry && <NativeSheet open onClose={closeDetail} title={entry.memo} eyebrow="Detail transaksi">
      <div className="register-detail-kpi">
        <p>{entry.direction==='income'?'Pemasukan':'Pengeluaran'}</p>
        <strong className="register-money" data-tone={entry.direction}>{entry.direction==='income'?'+':'−'}{rupiah.format(entry.amountIdr)}</strong>
        <p><time dateTime={entry.occurredOn}>{entry.occurredOn}</time> · <span className="workspace-status" data-status={entry.status}>{entry.book==='personal'?'Tercatat':statuses[entry.status]}</span></p>
      </div>
      {failure && <p role="alert">{failure}</p>}
      {message && <p role="status">{message}</p>}
          {entry.kind==='reimbursement' && <p>Penggantian biaya{entry.paidOn?' · Dibayar '+entry.paidOn:entry.status==='approved'?' · Menunggu pembayaran':''}</p>}
          {entry.note && <p>{entry.note}</p>}
          {entry.direction==='expense' && <FinanceProofPanel endpoint={endpoint+'/'+entry.id+'/proof'} />}
          <div className="agenda-actions">{entry.allowedActions.map((action) => (
            <button type="button" key={action} disabled={busy} onClick={() => setReview({ entry, action })}>{entry.kind==='reimbursement' && action==='reconcile'?'Catat pembayaran':actions[action]}</button>
          ))}</div>
          {review?.entry.id === entry.id && review.entry.version === entry.version && <form className="agenda-editor" onSubmit={decide}>
            <label>{review.action === 'reconcile' ? 'Referensi bukti' : 'Catatan keputusan'}
              <input name="note" maxLength={1000} required={review.action !== 'approve'} disabled={busy} />
            </label>
            {review.entry.kind==='reimbursement' && review.action==='reconcile' && <label>Tanggal pembayaran
              <input name="paidOn" type="date" min={review.entry.occurredOn} max={new Date().toISOString().slice(0,10)} required disabled={busy} />
            </label>}
            <div className="agenda-actions">
              <button type="submit" className="agenda-primary" disabled={busy}>Simpan {actions[review.action].toLowerCase()}</button>
              <button type="button" disabled={busy} onClick={() => setReview(undefined)}>Batal</button>
            </div>
          </form>}

    </NativeSheet>}

  </div>
}

function CashExportForm({endpoint,eventId,book}:{endpoint:string;eventId:string|null;book:FinanceBook}) {
  const [open,setOpen] = useState(false)
  const [busy,setBusy] = useState(false)
  const [failure,setFailure] = useState('')

  async function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFailure('')
    const data = new FormData(event.currentTarget)
    const input = cashExport.safeParse({ eventId,book,start:data.get('start'),end:data.get('end') })
    if (!input.success) { setFailure('Periksa rentang tanggal ekspor.'); return }
    setBusy(true)
    try {
      const response = await fetch(endpoint,{ method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input.data) })
      if (!response.ok || !response.headers.get('Content-Type')?.startsWith('text/csv')) {
        setFailure(response.status === 422 ? 'Ekspor melebihi 1.000 transaksi. Pilih rentang yang lebih pendek.' : 'Unduhan gagal. Periksa izin buku kas.')
        return
      }
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = 'buku-kas-' + input.data.start + '-' + input.data.end + '.csv'
      link.click()
      window.setTimeout(()=>URL.revokeObjectURL(url),1000)
    } catch { setFailure('Unduhan gagal. Coba lagi.') }
    finally { setBusy(false) }
  }

  return <>
    <button className="money-shortcut" type="button" aria-label="Ekspor buku kas" aria-haspopup="dialog" onClick={()=>setOpen(true)} disabled={busy}><span><OfficeIcon name="download"/></span>Ekspor</button>
    <NativeSheet open={open} onClose={()=>{setOpen(false);setFailure('')}} title="Ekspor buku kas" eyebrow="Keuangan">
      <form className="native-register-form" onSubmit={download}>
      <p>CSV memuat transaksi yang disetujui dan direkonsiliasi dalam buku kas ini.</p>
      <fieldset className="agenda-fields" disabled={busy}>
        <label>Tanggal awal ekspor<input name="start" type="date" required /></label>
        <label>Tanggal akhir ekspor<input name="end" type="date" required /></label>
      </fieldset>
      <button type="submit" disabled={busy}>Unduh CSV</button>
      {failure && <p role="alert">{failure}</p>}
      </form>
    </NativeSheet>
  </>
}
