import {DeskState} from './desk-system'
import './desk-operations.css'
import { approvalCreate, approvalDecision, approvalPath, approvalsPage, approvalTaskFollowUpPath, approvalTaskFollowUpStatus } from '@ayn/contracts'
import type { ApprovalCreate, ApprovalDecision, ApprovalsPage } from '@ayn/contracts'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'
import type {ExecutiveTarget} from './executive-queue'
import { OfficeIcon } from './office-icon'
import { NativeSheet } from './native-ui'
import {ApprovalTaskForm} from './approval-task-form'
import {useOfficePage} from './office-page'
import './approval-polish.css'
import './premium-planning.css'

const FixtureFollowUp=import.meta.env.DEV&&import.meta.env.VITE_AYN_TEST_APPROVAL_FOLLOW_UP==='1'
  ?lazy(()=>import('./fixture-approval-task-form')):null

type Entry = ApprovalsPage['entries'][number]
const statuses = { pending: 'Menunggu keputusan', approved: 'Disetujui', rejected: 'Ditolak', withdrawn: 'Ditarik' }
const actionNames = { approve: 'Setujui', reject: 'Tolak', withdraw: 'Tarik pengajuan' }
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone:'Asia/Jakarta' })

export function ApprovalPanel({ mandates,active,initialTarget,openTask }: { mandates: AccessMandate[];active:boolean;initialTarget?:ExecutiveTarget;openTask?:(target:ExecutiveTarget)=>void }) {
  const [selection, setSelection] = useState(initialTarget?.mandateId??'')
  const mandate = mandates.find(({ id }) => id === selection) ?? mandates[0]
  if (!mandate) return null
  return (
    <section className="agenda-panel office-module desk-page ops-approval premium-queue" aria-labelledby="approval-title">
      <header className="queue-title"><h2 id="approval-title">Persetujuan administratif</h2></header>
      {active && (
        <div className="approval-workspace">
          <label className="queue-scope"><span className="sr-only">Mandat persetujuan</span><OfficeIcon name="person"/>
            <select value={mandate.id} onChange={(event) => setSelection(event.target.value)}>
              {mandates.map((item) => <option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
            </select>
          </label>
          <ApprovalWorkspace key={mandate.id} mandateId={mandate.id} initialItem={initialTarget?.mandateId===mandate.id?initialTarget.itemId:undefined} openTask={openTask} />
        </div>
      )}
    </section>
  )
}

function ApprovalWorkspace({ mandateId,initialItem,openTask }: { mandateId: string;initialItem?:string;openTask?:(target:ExecutiveTarget)=>void }) {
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
  const [detailId, setDetailId] = useState<string|undefined>(initialItem)
  const activeStatusFilter=useRef<HTMLButtonElement>(null)
  const returnFocusAfterDecision=useRef(false)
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
          setListError(controller.signal.aborted ? 'Koneksi terlalu lama.'
            : 'Periksa akses mandat atau coba lagi.')
        }
      } finally {
        window.clearTimeout(timeout)
        if (current) setLoading(false)
      }
    })()
    return () => { current = false; window.clearTimeout(timeout); controller.abort() }
  }, [base, cursor, revision])

  useEffect(()=>{
    if (!detailId && returnFocusAfterDecision.current) {
      returnFocusAfterDecision.current=false
      activeStatusFilter.current?.focus()
    }
  },[detailId])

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
      // Refresh replaces the row that opened the detail. Focus the stable selected filter after closing it.
      returnFocusAfterDecision.current=true
      setDetailId(undefined)
      reload(cursor)
    }
  }

  const needsDecision=(item:Entry)=>item.status==='pending'&&item.reviewAvailable&&
    item.allowedActions.some(action=>action==='approve'||action==='reject')
  const requests=(page?.entries??[]).filter(item=>filter==='all'||
    (filter==='history'?item.status!=='pending':item.status===filter))
    .sort((a,b)=>b.createdAt.localeCompare(a.createdAt))
  const reviewCount = page?.entries.filter(needsDecision).length ?? 0
  const groups=[
    {name:'Untuk ditinjau',items:requests.filter(needsDecision)},
    {name:'Pengajuan lain',items:requests.filter(item=>item.status==='pending'&&!needsDecision(item))},
    {name:'Riwayat',items:requests.filter(item=>item.status!=='pending')},
  ]
  const historical=filter==='history'||filter==='approved'||filter==='rejected'

  return (
    <>
      {error && !composerOpen && !(detailId&&detail) && <p className="approval-state" role="alert">{error}</p>}
      {message && <p className="queue-notice" role="status">{message}</p>}
      <div className="queue-tools">
        <div className="queue-segments" role="group" aria-label="Status persetujuan">
          <button type="button" aria-pressed={filter==='all'} ref={filter==='all'?activeStatusFilter:undefined} onClick={()=>setFilter('all')}>Semua</button>
          <button type="button" aria-pressed={filter==='pending'} ref={filter==='pending'?activeStatusFilter:undefined} onClick={()=>setFilter('pending')}>Menunggu</button>
          <button type="button" aria-pressed={historical} ref={historical?activeStatusFilter:undefined} onClick={()=>setFilter('history')}>Riwayat</button>
        </div>
        <div className="queue-actions">
          {page?.canSubmit&&<button type="button" className="agenda-primary queue-main-action" disabled={busy||loading} onClick={()=>{setError('');setComposerOpen(true)}}><span aria-hidden="true">+</span> Buat pengajuan</button>}
        </div>
      </div>
      {historical&&<label className="queue-scope queue-history-scope">
        <span className="sr-only">Filter riwayat persetujuan</span><OfficeIcon name="approval"/>
        <select value={filter} onChange={event=>setFilter(event.target.value as typeof filter)}>
          <option value="history">Semua riwayat</option><option value="approved">Disetujui</option><option value="rejected">Ditolak</option>
        </select>
      </label>}
      {loading&&<DeskState kind="loading" title="Memuat persetujuan"/>}
      <div className="queue-list" aria-busy={loading}>
        {!loading&&listError&&<DeskState kind="error" title="Persetujuan belum bisa dimuat" detail={listError} action="Coba lagi" onAction={()=>reload(cursor)}/>}
        {!loading&&page&&detailId&&detailId===initialItem&&!detail&&<p className="queue-notice" role="status">Pengajuan tidak tersedia pada halaman awal mandat ini.</p>}
        {!loading&&page&&reviewCount>0&&!historical&&<p className="queue-counts"><strong data-alert>{reviewCount} perlu keputusan Anda</strong> · halaman ini</p>}
        {!loading&&page&&!requests.length&&<DeskState kind="empty" title={page.entries.length?'Tidak ada pengajuan yang cocok':'Belum ada pengajuan'}/>}
        {!loading&&groups.filter(group=>group.items.length>0).map(group=><section key={group.name} className="queue-group" aria-label={group.name}>
          <h3>{group.name}<span>{group.items.length}</span></h3>
          <ul>{group.items.map(item=>{
            const review=needsDecision(item)
            return <li key={item.id}>
              <button className="queue-record queue-approval-record" type="button" aria-haspopup="dialog"
                aria-label={review?'Tinjau pengajuan':'Lihat detail pengajuan'} aria-describedby={'queue-approval-'+item.id} onClick={()=>{setError('');setDetailId(item.id)}}>
                <i className="queue-status" data-status={item.status} aria-hidden="true"/>
                <span className="queue-record-copy" id={'queue-approval-'+item.id}><strong>{item.title}</strong>
                  <small>{statuses[item.status]} · {item.requesterMandateId===mandateId?'Pengajuan Anda':'Pengajuan masuk'}</small>
                </span>
                <span className="queue-record-end">
                  <time dateTime={item.createdAt}>{dateTime.format(new Date(item.createdAt))}</time>
                  <span className="queue-review" data-review={review}>{review?'Tinjau':<OfficeIcon name="arrow"/>}</span>
                </span>
              </button>
            </li>
          })}</ul>
        </section>)}
        <div className="queue-footer">
          <button type="button" className="queue-quiet" disabled={busy||loading} onClick={()=>{setError('');reload()}}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Perbarui persetujuan</span></button>
          {page?.next&&<button type="button" className="queue-quiet" disabled={busy||loading} onClick={()=>reload(page.next)}>Halaman pengajuan berikutnya</button>}
        </div>
      </div>
      <NativeSheet open={Boolean(detailId && detail)} onClose={() => { if(!busy){setDetailId(undefined);setError('')} }}
        title={detail?.title ?? 'Detail pengajuan'} eyebrow="Persetujuan" description={detail && statuses[detail.status]}>
        {detail && <div className="approval-detail queue-approval-detail">
          {error && <p role="alert" className="approval-state">{error}</p>}
                  <p className="approval-notes">{detail.description}</p>
                  <dl className="approval-people">
                    <div><dt>Pengaju</dt><dd className="queue-person">{detail.requesterEmail}</dd></div>
                    <div><dt>Pemeriksa</dt><dd className="queue-person">{detail.reviewerEmail}</dd></div>
                  </dl>
                  {detail.decisionNote && <p className="approval-notes"><strong>Catatan keputusan:</strong> {detail.decisionNote}</p>}
                  {detail.status === 'pending' && !detail.reviewAvailable && (
                    <p className="approval-state">Mandat pemeriksa tidak lagi berlaku. Tarik pengajuan sebelum membuat yang baru.</p>
                  )}
                  {!FixtureFollowUp&&detail.status==='approved'&&detail.reviewAvailable&&detail.requesterMandateId!==mandateId&&
                    <NativeApprovalTask key={detail.id+':'+detail.version} item={detail} mandateId={mandateId} openTask={openTask}/>}
                  {FixtureFollowUp && detail.status==='approved' && detail.reviewAvailable &&
                    location.origin.startsWith('http://127.0.0.1:') &&
                    document.querySelector('meta[name="ayn-local-approval-follow-up"]')?.getAttribute('content')===mandateId &&
                    <Suspense fallback={<p role="status">Memuat tindak lanjut simulasi…</p>}>
                      <FixtureFollowUp key={detail.id+':'+detail.version} item={detail} path={base+'/'+encodeURIComponent(detail.id)+'/fixture-task-follow-up'}/>
                    </Suspense>}
                  {detail.allowedActions.length > 0 && (
                    <DecisionForm key={detail.version} item={detail} busy={busy} decide={(decision) => void decide(detail, decision)} />
                  )}
        </div>}
      </NativeSheet>
      <NativeSheet open={Boolean(composerOpen && page?.canSubmit)} onClose={() => { if(!busy){setComposerOpen(false);setError('')} }}
        title="Ajukan ke atasan langsung" eyebrow="Persetujuan">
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
      <button type="submit" className="agenda-primary" disabled={busy || !action}>Simpan keputusan</button>
    </form>
  )
}


function NativeApprovalTask({item,mandateId,openTask}:{item:Entry;mandateId:string;openTask?:(target:ExecutiveTarget)=>void}) {
  const path=approvalTaskFollowUpPath(mandateId,item.id)
  const result=useOfficePage(path,approvalTaskFollowUpStatus)
  if(result.loading)return null
  if(result.error)return result.status===401||result.status===403||result.status===404?null:
    <DeskState kind="error" title="Status tindak lanjut belum bisa dimuat" action="Coba lagi" onAction={result.refresh}/>
  if(result.page?.sourceVersion!==item.version)return null
  if(result.page.state==='created'){
    const taskId=result.page.taskId
    return <>
      <p role="status">Tugas tindak lanjut sudah tercatat untuk pengaju.</p>
      {taskId&&openTask&&<button type="button" className="queue-quiet" onClick={()=>openTask({mandateId,itemId:taskId})}>
        Buka tugas tindak lanjut
      </button>}
    </>
  }
  return <ApprovalTaskForm item={item} path={path} onSaved={result.refresh}/>
}
