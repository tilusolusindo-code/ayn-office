import { approvalCreate, approvalDecision, approvalPath, approvalsPage } from '@ayn/contracts'
import type { ApprovalCreate, ApprovalDecision, ApprovalsPage } from '@ayn/contracts'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'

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
        <h2 id="approval-title">Persetujuan administratif</h2>
      </div>
      {active && (
        <div className="mt-4">
          <label>Mandat persetujuan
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
  const [draftId, setDraftId] = useState(() => crypto.randomUUID())
  const base = approvalPath(mandateId)

  useEffect(() => {
    const controller = new AbortController()
    const query = cursor ? '?' + new URLSearchParams({ beforeAt: cursor.at, beforeId: cursor.id }) : ''
    void (async () => {
      try {
        const response = await fetch(base + query, { cache: 'no-store', signal: controller.signal })
        if (!response.ok) throw new Error('Approvals unavailable')
        const result = approvalsPage.parse(await response.json())
        if (!controller.signal.aborted) setPage(result)
      } catch {
        if (!controller.signal.aborted) {
          setPage(undefined)
          setError('Daftar persetujuan belum dapat dimuat. Periksa akses Anda.')
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })()
    return () => controller.abort()
  }, [base, cursor, revision])

  function reload(next: ApprovalsPage['next'] = null) {
    setLoading(true)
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

  return (
    <>
      {error && <p className="agenda-caption" role="alert">{error}</p>}
      {message && <p className="agenda-caption" role="status">{message}</p>}
      <div className="agenda-heading mt-4">
        <h3 className="font-semibold">Daftar pengajuan</h3>
        <button type="button" disabled={busy || loading} onClick={() => { setError(''); reload() }}>Perbarui persetujuan</button>
      </div>
      <div className="workspace-filters">
        <label>Status persetujuan<select value={filter} onChange={event=>setFilter(event.target.value)}>
          <option value="all">Semua pengajuan</option><option value="pending">Menunggu keputusan</option>
          <option value="approved">Disetujui</option><option value="rejected">Ditolak</option>
          <option value="history">Riwayat persetujuan</option>
        </select></label>
      </div>
      {loading && <p role="status" className="agenda-caption">Memuat persetujuan…</p>}
      {!loading && page && (requests.length ? (
        <ul className="agenda-list mt-3">
          {requests.map((item) => (
            <li key={item.id} className="agenda-item">
              <div>
                <h4 className="font-semibold">{item.title}</h4>
                <p><span className="workspace-status" data-status={item.status}>{statuses[item.status]}</span> · {item.requesterMandateId === mandateId ? 'Pengajuan Anda' : 'Pengajuan masuk'}</p>
                <p>Pengaju: {item.requesterEmail}</p>
                <p>Pemeriksa: {item.reviewerEmail}</p>
                <p>Diajukan <time dateTime={item.createdAt}>{dateTime.format(new Date(item.createdAt))}</time></p>
                <p className="agenda-notes">{item.description}</p>
                {item.decisionNote && <p className="agenda-notes">Catatan keputusan: {item.decisionNote}</p>}
                {item.status === 'pending' && !item.reviewAvailable && (
                  <p role="status">Mandat pemeriksa tidak lagi berlaku. Tarik pengajuan sebelum membuat yang baru.</p>
                )}
                {item.allowedActions.length > 0 && (
                  <DecisionForm key={item.version} item={item} busy={busy} decide={(decision) => void decide(item, decision)} />
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="workspace-empty">{page.entries.length?'Tidak ada pengajuan yang cocok pada halaman ini.':'Belum ada pengajuan untuk mandat ini.'}</p>)}
      {page?.next && <button type="button" disabled={busy || loading} onClick={() => reload(page.next)}>Halaman pengajuan berikutnya</button>}
      {page?.canSubmit && (
        <form className="agenda-editor" onSubmit={create}>
          <h3>Ajukan ke atasan langsung</h3>
          <div className="agenda-fields">
            <label className="agenda-span">Judul pengajuan<input name="title" required maxLength={160} disabled={busy || loading} /></label>
            <label className="agenda-span">Rincian pengajuan<textarea name="description" required rows={3} maxLength={2000} disabled={busy || loading} /></label>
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
    <form className="mt-3 grid gap-2" onSubmit={submit}>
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
