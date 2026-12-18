import { FinanceProofPanel } from './finance-proof'
import { budgetCreate, budgetDecision, budgetPage, cashExport, financeCreate, financeDecision, financeEvents, financePage, financePath } from '@ayn/contracts'
import type { BudgetPage, FinancePage } from '@ayn/contracts'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'
import { useOfficePage } from './office-page'

const rupiah = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })
const statuses = { pending: 'Menunggu persetujuan', approved: 'Disetujui', rejected: 'Ditolak', reconciled: 'Direkonsiliasi' }
const actions = { approve: 'Setujui', reject: 'Tolak', reconcile: 'Cocokkan bukti' }
type Entry = FinancePage['entries'][number]

export function FinancePanel({ mandates }: { mandates: AccessMandate[] }) {
  const allowed = mandates.filter((item) => item.role === 'owner' || item.role === 'treasurer')
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState('')
  const active = allowed.find(({ id }) => id === selected) ?? allowed[0]
  if (!active) return null
  return <section className="agenda-panel" aria-labelledby="finance-title">
    <div className="agenda-heading">
      <h2 id="finance-title">Keuangan</h2>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Tutup buku kas' : 'Buka buku kas'}</button>
    </div>
    {open && <div className="mt-4">
      {allowed.length > 1 && <label>Mandat keuangan<select value={active.id} onChange={(event) => setSelected(event.target.value)}>
        {allowed.map((item) => <option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
      </select></label>}
      <FinanceBooks key={active.id} endpoint={financePath(active.id)} />
    </div>}
  </section>
}

function FinanceBooks({ endpoint }: { endpoint: string }) {
  const [selected, setSelected] = useState('')
  const [budgetOpen, setBudgetOpen] = useState(false)
  const [after, setAfter] = useState<string>()
  const { page, loading, error, refresh } = useOfficePage(endpoint + '/events' + (after ? '?' + new URLSearchParams({ after }) : ''), financeEvents)
  return <>
    <label>Buku kas<select value={selected} onChange={(event) => setSelected(event.target.value)}>
      <option value="">Organisasi</option>
      {page?.entries.map((entry) => <option value={entry.id} key={entry.id}>{entry.name}</option>)}
    </select></label>
    {error && <p role="alert">{error} <button type="button" onClick={refresh}>Muat ulang event</button></p>}
    {page?.next && <button type="button" disabled={loading} onClick={() => { setSelected(''); setAfter(page.next!); refresh() }}>Event berikutnya</button>}
    {after && <button type="button" disabled={loading} onClick={() => { setSelected(''); setAfter(undefined); refresh() }}>Event halaman awal</button>}
    <CashBook key={selected} endpoint={endpoint + '/entries'} eventId={selected || null} />
    <section className="mandate-panel" aria-label="Rencana anggaran biaya">
      <div className="agenda-heading">
        <h3>Rencana anggaran biaya</h3>
        <button type="button" aria-expanded={budgetOpen} onClick={() => setBudgetOpen(!budgetOpen)}>{budgetOpen ? 'Tutup RAB' : 'Buka RAB'}</button>
      </div>
      {budgetOpen && <BudgetBook key={'budget:' + selected} endpoint={endpoint + '/budgets'} eventId={selected || null} />}
    </section>
  </>
}

function BudgetBook({ endpoint, eventId }: { endpoint: string; eventId: string | null }) {
  const [after, setAfter] = useState<string>()
  const [draft, setDraft] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [rejecting, setRejecting] = useState('')
  const params = new URLSearchParams()
  if (eventId) params.set('eventId',eventId)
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
    const input = budgetCreate.safeParse({ id:draft,eventId,label:fields.get('label'),
      quantity:Number(fields.get('quantity')),unitPriceIdr:Number(fields.get('unitPriceIdr')) })
    if (!input.success) { setFailure('Periksa uraian, kuantitas, dan harga satuan.'); return }
    if (await save(endpoint,'POST',input.data)) {
      form.reset()
      setDraft(crypto.randomUUID())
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

  return <>
    <button type="button" disabled={busy || loading} onClick={() => { setAfter(undefined); setRejecting(''); refresh() }}>Perbarui RAB</button>
    {(failure || error) && <p role="alert">{failure || error}</p>}
    {loading && <p role="status">Memuat RAB…</p>}
    {page && !loading && <>
      <p>Anggaran disetujui {rupiah.format(BigInt(page.approvedBudget))} · Realisasi {rupiah.format(BigInt(page.actualExpense))}
        {' · '}Sisa {rupiah.format(BigInt(page.approvedBudget) - BigInt(page.actualExpense))}</p>
      <form className="agenda-editor" onSubmit={submit}>
        <fieldset className="agenda-fields" disabled={busy}>
          <label className="agenda-span">Uraian anggaran<input name="label" maxLength={160} required /></label>
          <label>Kuantitas<input name="quantity" type="number" min={1} max={100_000} step={1} required /></label>
          <label>Harga satuan rupiah<input name="unitPriceIdr" type="number" min={1} max={1_000_000_000_000} step={1} required /></label>
        </fieldset>
        <button type="submit" className="agenda-primary" disabled={busy}>Ajukan baris RAB</button>
      </form>
      {page.entries.length === 0 && <p>Belum ada baris RAB.</p>}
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

function CashBook({ endpoint, eventId }: { endpoint: string; eventId: string | null }) {
  const [after, setAfter] = useState<string>()
  const [draft, setDraft] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const [review, setReview] = useState<{ entry: Entry; action: Entry['allowedActions'][number] }>()
  const params = new URLSearchParams()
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
    const input = financeCreate.safeParse({ id: draft, eventId, direction: fields.get('direction'),
      amountIdr: Number(fields.get('amount')), occurredOn: fields.get('occurredOn'), memo: fields.get('memo') })
    if (!input.success) { setFailure('Isi nilai rupiah bulat positif, tanggal, dan keterangan.'); return }
    if (await save(endpoint,'POST',input.data)) {
      form.reset()
      setDraft(crypto.randomUUID())
      setAfter(undefined)
      setMessage('Transaksi diajukan.')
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

  return <div className="mt-4">
    <div className="agenda-heading">
      <h3 className="font-semibold">Transaksi buku kas</h3>
      <button type="button" disabled={busy || loading} onClick={() => { setReview(undefined); setAfter(undefined); refresh() }}>Perbarui buku kas</button>
    </div>
    {loading && <p role="status">Memuat buku kas…</p>}
    {message && <p role="status">{message}</p>}
    {(failure || error) && <p role="alert">{failure || error}</p>}
    {page && !loading && <>
      <p className="agenda-caption">Pemasukan {rupiah.format(BigInt(page.income))} · Pengeluaran {rupiah.format(BigInt(page.expense))}
        {' · '}Saldo {rupiah.format(BigInt(page.income) - BigInt(page.expense))}</p>
      <CashExportForm endpoint={endpoint + '/export'} eventId={eventId} />
      <form className="agenda-editor" onSubmit={submit}>
        <h4>Ajukan transaksi</h4>
        <fieldset className="agenda-fields" disabled={busy}>
          <label>Jenis transaksi<select name="direction"><option value="income">Pemasukan</option><option value="expense">Pengeluaran</option></select></label>
          <label>Jumlah rupiah<input name="amount" type="number" required min={1} max={1_000_000_000_000} step={1} /></label>
          <label>Tanggal transaksi<input name="occurredOn" type="date" required /></label>
          <label>Keterangan transaksi<input name="memo" required maxLength={200} /></label>
        </fieldset>
        <button type="submit" className="agenda-primary" disabled={busy}>Ajukan transaksi</button>
      </form>
      {page.entries.length === 0 && <p>Belum ada transaksi pada buku kas ini.</p>}
      <ul className="agenda-list">
        {page.entries.map((entry) => <li className="agenda-item" key={entry.id}><div className="w-full">
          <h4 className="font-semibold">{entry.memo}</h4>
          <p>{entry.occurredOn} · {entry.direction === 'income' ? 'Pemasukan' : 'Pengeluaran'} · {rupiah.format(entry.amountIdr)} · {statuses[entry.status]}</p>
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
        </div></li>)}
      </ul>
      {page.next && <button type="button" disabled={busy} onClick={() => { setAfter(page.next!); setReview(undefined); refresh() }}>Transaksi berikutnya</button>}
    </>}
  </div>
}

function CashExportForm({ endpoint, eventId }: { endpoint: string; eventId: string | null }) {
  const [open,setOpen] = useState(false)
  const [busy,setBusy] = useState(false)
  const [failure,setFailure] = useState('')

  async function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFailure('')
    const data = new FormData(event.currentTarget)
    const input = cashExport.safeParse({ eventId,start:data.get('start'),end:data.get('end') })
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
    <button type="button" aria-expanded={open} onClick={()=>setOpen(!open)} disabled={busy}>{open?'Tutup ekspor':'Ekspor buku kas'}</button>
    {open && <form className="agenda-editor" onSubmit={download}>
      <p>CSV memuat transaksi yang disetujui dan direkonsiliasi dalam buku kas ini.</p>
      <fieldset className="agenda-fields" disabled={busy}>
        <label>Tanggal awal ekspor<input name="start" type="date" required /></label>
        <label>Tanggal akhir ekspor<input name="end" type="date" required /></label>
      </fieldset>
      <button type="submit" disabled={busy}>Unduh CSV</button>
      {failure && <p role="alert">{failure}</p>}
    </form>}
  </>
}
