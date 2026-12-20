import {DeskPageHeader,DeskState} from './desk-system'
import './desk-operations.css'
import { approvalCreate, approvalDecision, approvalPath, approvalsPage } from '@ayn/contracts'
import type { ApprovalCreate, ApprovalDecision, ApprovalsPage } from '@ayn/contracts'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'
import { OfficeIcon } from './office-icon'
import { NativeSheet, NativeState } from './native-ui'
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
    <section className="agenda-panel office-module desk-page ops-approval" aria-labelledby="approval-title">
      <DeskPageHeader id="approval-title" title="Persetujuan administratif" kicker="Meja keputusan" icon="approval" description="Tinjau permintaan masuk dan pantau pengajuan Anda."/>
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
  const [filter,setFilter]=useState<'all'|'pending'|'approved'|'rejected'|'history'>('all')
  const [cursor, setCursor] = useState<ApprovalsPage['next']>(null)
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [listError, setListError] = useState('')
  const [composerOpen, setComposerOpen] = useState(false)
  const [detailId, setDetailId] = useState<string>()
  const detail = page?.entries.find(item => item.id === detailId)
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
      setComposerOpen(false)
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
      setDetailId(undefined)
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
      {error && !composerOpen && !(detailId&&detail) && <p className="approval-state" role="alert">{error}</p>}
      {message && <p className="approval-state" role="status">{message}</p>}
      <div className="approval-toolbar desk-toolbar ops-toolbar">
        <div>
          <h3>Daftar pengajuan</h3>
          {!loading && page && <p className="approval-muted">{reviewCount > 0
            ? `${reviewCount} perlu Anda tinjau pada halaman ini.`
            : 'Tidak ada keputusan untuk Anda pada halaman ini.'}</p>}
        </div>
        <div className="approval-toolbar-actions">
          <button type="button" disabled={busy || loading} onClick={() => { setError(''); reload() }}>Perbarui persetujuan</button>
          {page?.canSubmit && <button type="button" className="agenda-primary" disabled={busy || loading} onClick={() => { setError(''); setComposerOpen(true) }}>Buat pengajuan</button>}
        </div>
      </div>
      {loading && <NativeState kind="loading" title="Memuat persetujuan" description="Menyiapkan antrean untuk mandat ini." />}
      <div className="approval-results" aria-busy={loading}>
        {page&&!loading&&<>
          <dl className="ops-strip" aria-label="Ringkasan pengajuan pada halaman ini">
            <div><dt>Perlu keputusan Anda</dt><dd>{reviewCount}</dd></div>
            <div><dt>Menunggu keputusan</dt><dd>{page.entries.filter(item=>item.status==='pending').length}</dd></div>
            <div><dt>Riwayat</dt><dd>{page.entries.filter(item=>item.status!=='pending').length}</dd></div>
          </dl>
          <div className="ops-filter" role="group" aria-label="Status persetujuan">
            {([['all','Semua pengajuan'],['pending','Menunggu keputusan'],['approved','Disetujui'],['rejected','Ditolak'],['history','Riwayat persetujuan']] as const).map(([key,label])=><button key={key} type="button" aria-pressed={filter===key} onClick={()=>setFilter(key)}>{label}</button>)}
          </div>
        </>}
        {!loading&&listError&&<DeskState kind="error" title="Daftar belum tersedia" detail={listError} action="Coba lagi" onAction={()=>reload(cursor)}/>}
        {!loading && page && (requests.length ? (
          <ul className="approval-list desk-worklist ops-worklist">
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
                  <button className="approval-open" type="button" aria-haspopup="dialog" onClick={() => { setError(''); setDetailId(item.id) }}>
                    {needsDecision ? 'Tinjau pengajuan' : 'Lihat detail pengajuan'} <OfficeIcon name="arrow" />
                  </button>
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
      <NativeSheet open={Boolean(detailId && detail)} onClose={() => { if(!busy){setDetailId(undefined);setError('')} }}
        title={detail?.title ?? 'Detail pengajuan'} eyebrow="Persetujuan" description={detail && statuses[detail.status]}>
        {detail && <div className="approval-detail">
          {error && <p role="alert" className="approval-state">{error}</p>}
                  <p className="approval-notes">{detail.description}</p>
                  <dl className="approval-people">
                    <div><dt>Pengaju</dt><dd>{detail.requesterEmail}</dd></div>
                    <div><dt>Pemeriksa</dt><dd>{detail.reviewerEmail}</dd></div>
                  </dl>
                  {detail.decisionNote && <p className="approval-notes"><strong>Catatan keputusan:</strong> {detail.decisionNote}</p>}
                  {detail.status === 'pending' && !detail.reviewAvailable && (
                    <p className="approval-state">Mandat pemeriksa tidak lagi berlaku. Tarik pengajuan sebelum membuat yang baru.</p>
                  )}
                  {detail.allowedActions.length > 0 && (
                    <DecisionForm key={detail.version} item={detail} busy={busy} decide={(decision) => void decide(detail, decision)} />
                  )}
        </div>}
      </NativeSheet>
      <NativeSheet open={Boolean(composerOpen && page?.canSubmit)} onClose={() => { if(!busy){setComposerOpen(false);setError('')} }}
        title="Ajukan ke atasan langsung" eyebrow="Persetujuan" description="Sertakan informasi yang diperlukan untuk mengambil keputusan.">
        <form className="approval-composer" onSubmit={create}>
          {error && <p role="alert" className="approval-state">{error}</p>}
          <div className="approval-fields">
            <label>Judul pengajuan<input name="title" required maxLength={160} disabled={busy || loading} /></label>
            <label>Rincian pengajuan<textarea name="description" required rows={3} maxLength={2000} disabled={busy || loading} /></label>
          </div>
          <button type="submit" className="agenda-primary" disabled={busy || loading}>Kirim pengajuan</button>
        </form>
      </NativeSheet>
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
