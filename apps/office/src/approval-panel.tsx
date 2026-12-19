import { approvalCreate, approvalDecision, approvalPath, approvalsPage } from '@ayn/contracts'
import type { ApprovalCreate, ApprovalDecision, ApprovalsPage } from '@ayn/contracts'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'
import { OfficeIcon } from './office-icon'
import './approval-polish.css'

type Entry = ApprovalsPage['entries'][number]
const statuses = { pending: 'Menunggu keputusan', approved: 'Disetujui', rejected: 'Ditolak', withdrawn: 'Ditarik' }
const actionNames = { approve: 'Setujui', reject: 'Tolak', withdraw: 'Tarik pengajuan' }
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export function ApprovalPanel({ mandates,active }: { mandates: AccessMandate[];active:boolean }) {
  const [selection, setSelection] = useState('')
  const mandate = mandates.find(({ id }) => id === selection) ?? mandates[0]
  if (!mandate) return null
  return (
    <section className="agenda-panel office-module" aria-labelledby="approval-title">
      <div className="agenda-heading">
        <div>
          <h2 id="approval-title">Persetujuan administratif</h2>
          <p className="approval-muted">Tinjau permintaan masuk dan pantau keputusan atas pengajuan Anda.</p>
        </div>
      </div>
      {active && (
        <div className="approval-workspace">
          <label className="approval-scope">Mandat persetujuan
            <select value={mandate.id} onChange={(event) => setSelection(event.target.value)}>
              {mandates.map((item) => <option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
            </select>
          </label>
          <ApprovalWorkspace key={mandate.id} mandateId={mandate.id} />
        </div>
      )}
    </section>
  )
}

function ApprovalWorkspace({ mandateId }: { mandateId: string }) {
  const [page, setPage] = useState<ApprovalsPage>()
  const [filter,setFilter]=useState('all')
  const [cursor, setCursor] = useState<ApprovalsPage['next']>(null)
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [listError, setListError] = useState('')
  const [draftId, setDraftId] = useState(() => crypto.randomUUID())
  const base = approvalPath(mandateId)

  useEffect(() => {
    const controller = new AbortController()
    let current = true
    const timeout = window.setTimeout(() => controller.abort(), 12_000)
    const query = cursor ? '?' + new URLSearchParams({ beforeAt: cursor.at, beforeId: cursor.id }) : ''
    void (async () => {
      try {
        const response = await fetch(base + query, { cache: 'no-store', signal: controller.signal })
        if (!response.ok) throw new Error('Approvals unavailable')
        const result = approvalsPage.parse(await response.json())
        if (current) { setPage(result); setListError('') }
      } catch {
        if (current) {
          setPage(undefined)
          setListError(controller.signal.aborted ? 'Koneksi terlalu lama. Muat ulang daftar persetujuan.'
            : 'Daftar persetujuan belum dapat dimuat. Periksa akses mandat atau coba lagi.')
        }
      } finally {
        window.clearTimeout(timeout)
        if (current) setLoading(false)
      }
    })()
    return () => { current = false; window.clearTimeout(timeout); controller.abort() }
  }, [base, cursor, revision])

  function reload(next: ApprovalsPage['next'] = null) {
    setLoading(true)
    setListError('')
    setCursor(next)
    setRevision((value) => value + 1)
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || loading || !page?.canSubmit) return
    const form = event.currentTarget
    const values = new FormData(form)
    const parsed = approvalCreate.safeParse({ id: draftId, title: values.get('title'), description: values.get('description') })
    if (!parsed.success) {
      setError('Isi judul dan rincian pengajuan.')
      return
    }
    const success = await save(base, 'POST', parsed.data)
    if (success) {
      form.reset()
      setDraftId(crypto.randomUUID())
      setMessage('Pengajuan tersimpan.')
      reload()
    }
  }

  async function save(path: string, method: 'POST' | 'PATCH', input: ApprovalCreate | ApprovalDecision) {
    if (busy || loading) return false
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const response = await fetch(path, {
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
      })
      if (response.ok) return true
      if (response.status === 404 || response.status === 409) {
        reload()
        setError('Pengajuan atau akses telah berubah. Periksa daftar terbaru.')
      } else {
        setError('Pengajuan belum dapat disimpan.')
      }
    } catch {
      reload()
      setError('Hasil penyimpanan belum dapat dikonfirmasi. Periksa daftar terbaru sebelum mencoba lagi.')
    } finally {
      setBusy(false)
    }
    return false
  }

  async function decide(item: Entry, decision: ApprovalDecision) {
    if (await save(base + '/' + item.id, 'PATCH', decision)) {
      setMessage('Keputusan tersimpan.')
      reload(cursor)
    }
  }

  const requests=(page?.entries??[]).filter(item=>filter==='all'||
    (filter==='history'?item.status!=='pending':item.status===filter))
    .sort((a,b)=>Number(b.status==='pending'&&b.reviewAvailable)-Number(a.status==='pending'&&a.reviewAvailable)||
      b.createdAt.localeCompare(a.createdAt))

  const reviewCount = page?.entries.filter(item => item.status === 'pending' &&
    item.reviewAvailable && item.allowedActions.some(action => action === 'approve' || action === 'reject')).length ?? 0

  return (
    <>
      {error && <p className="approval-state" role="alert">{error}</p>}
      {message && <p className="approval-state" role="status">{message}</p>}
      <div className="approval-toolbar">
        <div>
          <h3>Daftar pengajuan</h3>
          {!loading && page && <p className="approval-muted">{reviewCount > 0
            ? `${reviewCount} perlu Anda tinjau pada halaman ini.`
            : 'Tidak ada keputusan untuk Anda pada halaman ini.'}</p>}
        </div>
        <button type="button" disabled={busy || loading} onClick={() => { setError(''); reload() }}>Perbarui persetujuan</button>
      </div>
      {loading && <p role="status" className="approval-state">Memuat persetujuan untuk mandat ini…</p>}
      <div className="approval-results" aria-busy={loading}>
        {page && !loading && <label className="approval-scope">Status persetujuan
          <select value={filter} onChange={event=>setFilter(event.target.value)}>
            <option value="all">Semua pengajuan</option><option value="pending">Menunggu keputusan</option>
            <option value="approved">Disetujui</option><option value="rejected">Ditolak</option>
            <option value="history">Riwayat persetujuan</option>
          </select>
        </label>}
        {!loading && listError && <div role="alert" className="approval-state">
          <p>{listError}</p><button type="button" onClick={() => reload(cursor)}>Coba lagi</button>
        </div>}
        {!loading && page && (requests.length ? (
          <ul className="approval-list">
            {requests.map(item => {
              const needsDecision = item.status === 'pending' && item.reviewAvailable &&
                item.allowedActions.some(action => action === 'approve' || action === 'reject')
              return (
                <li key={item.id} className="approval-record" data-needs-decision={needsDecision}>
                  <div className="approval-record-header">
                    <div>
                      <p className="approval-muted"><span className="workspace-status" data-status={item.status}>{statuses[item.status]}</span> · {item.requesterMandateId === mandateId ? 'Pengajuan Anda' : 'Pengajuan masuk'}</p>
                      <h4>{item.title}</h4>
                    </div>
                    <time className="approval-muted" dateTime={item.createdAt}>{dateTime.format(new Date(item.createdAt))}</time>
                  </div>
                  <p className="approval-notes">{item.description}</p>
                  <dl className="approval-people">
                    <div><dt>Pengaju</dt><dd>{item.requesterEmail}</dd></div>
                    <div><dt>Pemeriksa</dt><dd>{item.reviewerEmail}</dd></div>
                  </dl>
                  {item.decisionNote && <p className="approval-notes"><strong>Catatan keputusan:</strong> {item.decisionNote}</p>}
                  {item.status === 'pending' && !item.reviewAvailable && (
                    <p className="approval-state">Mandat pemeriksa tidak lagi berlaku. Tarik pengajuan sebelum membuat yang baru.</p>
                  )}
                  {item.allowedActions.length > 0 && (
                    <DecisionForm key={item.version} item={item} busy={busy} decide={(decision) => void decide(item, decision)} />
                  )}
                </li>
              )
            })}
          </ul>
        ) : <div className="approval-state">
          <OfficeIcon name="approval" />
          <p><strong>{page.entries.length ? 'Tidak ada hasil untuk filter ini' : 'Belum ada pengajuan'}</strong><br />
            {page.entries.length ? 'Pilih status lain untuk melihat pengajuan pada halaman ini.' : 'Pengajuan yang dapat Anda akses akan muncul di sini.'}</p>
        </div>)}
        {page?.next && <button type="button" disabled={busy || loading} onClick={() => reload(page.next)}>Halaman pengajuan berikutnya</button>}
      </div>
      {page?.canSubmit && (
        <form className="approval-composer" onSubmit={create}>
          <div>
            <h3>Ajukan ke atasan langsung</h3>
            <p className="approval-muted">Sertakan informasi yang diperlukan untuk mengambil keputusan.</p>
          </div>
          <div className="approval-fields">
            <label>Judul pengajuan<input name="title" required maxLength={160} disabled={busy || loading} /></label>
            <label>Rincian pengajuan<textarea name="description" required rows={3} maxLength={2000} disabled={busy || loading} /></label>
          </div>
          <button type="submit" className="agenda-primary" disabled={busy || loading}>Kirim pengajuan</button>
        </form>
      )}
    </>
  )
}

function DecisionForm({ item, busy, decide }: {
  item: Entry; busy: boolean; decide: (input: ApprovalDecision) => void
}) {
  const [action, setAction] = useState('')
  const [invalid, setInvalid] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const parsed = approvalDecision.safeParse({ action, version: item.version, note: new FormData(event.currentTarget).get('note') })
    if (parsed.success) {
      setInvalid(false)
      decide(parsed.data)
    } else setInvalid(true)
  }
  return (
    <form className="approval-decision approval-fields" onSubmit={submit}>
      <label>Keputusan
        <select required value={action} disabled={busy} onChange={(event) => setAction(event.target.value)}>
          <option value="">Pilih keputusan</option>
          {item.allowedActions.map((value) => <option key={value} value={value}>{actionNames[value]}</option>)}
        </select>
      </label>
      <label>{action === 'reject' ? 'Alasan penolakan' : 'Catatan keputusan (opsional)'}
        <textarea name="note" maxLength={1000} required={action === 'reject'} rows={2} disabled={busy} />
      </label>
      {invalid && <p role="alert">Periksa keputusan dan alasan penolakan.</p>}
      <button type="submit" disabled={busy || !action}>Simpan keputusan</button>
    </form>
  )
}
