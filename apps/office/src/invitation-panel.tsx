import {DeskPageHeader,DeskState} from './desk-system'
import {handoverContinuity} from './handover-continuity'
import type {HandoverHistoryFilter} from './handover-continuity'
import {formatWib} from './wib-display'
import {useOfficePage} from './office-page'
import './desk-admin.css'
import './premium-operations.css'
import { OfficeIcon } from './office-icon'
import { NativeSheet } from './native-ui'
import {
  delegatedHandoverContinuity, delegatedHandoverContinuityPath, delegatedInvitationCreate, delegatedInvitationIssued,
  delegatedInvitationList, delegationPath, delegationScopes,
} from '@ayn/contracts'
import type { DelegatedInvitationCreate, DelegatedInvitationList, DelegationScopes } from '@ayn/contracts'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { mandateLabel, roleNames } from './access-labels'
import type { AccessMandate } from './access-labels'
import { MandatePanel } from './mandate-panel'

const delegateRoles = new Set(['owner', 'assistant', 'event_lead', 'division_lead'])
const statusNames = {
  active: 'Menunggu penerima', accepted: 'Diterima', revoked: 'Ditarik', expired: 'Kedaluwarsa',
  invalidated: 'Mandat berubah, tautan tidak berlaku',
}
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export function InvitationPanel({ mandates, active }: { mandates: AccessMandate[]; active: boolean }) {
  const [tab,setTab]=useState<'invitations'|'mandates'>('invitations')
  const [mandatesVisited,setMandatesVisited]=useState(false)
  const [mandateId,setMandateId]=useState('')
  const [handoverRevision,setHandoverRevision]=useState(0)
  const candidates=mandates.filter(({ role }) => delegateRoles.has(role))
  const mandate=candidates.find(({ id }) => id === mandateId) ?? candidates[0]
  if (!mandate) return null

  return <section className="agenda-panel office-module invitations desk-page desk-admin native-ops" aria-labelledby="invitation-title">
    <DeskPageHeader id="invitation-title" title="Undangan tim" kicker="Akses ruang kerja" icon="invite" />
    {active && <>
      {candidates.length > 1 && <label className="native-ops-scope">Mandat pemberi undangan
        <select value={mandate.id} onChange={event=>setMandateId(event.target.value)}>
          {candidates.map(item=><option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
        </select>
      </label>}
      <div className="native-ops-tabs" role="group" aria-label="Bagian undangan tim">
        <button type="button" aria-pressed={tab==='invitations'} onClick={()=>setTab('invitations')}><OfficeIcon name="invite"/> Undangan</button>
        <button type="button" aria-pressed={tab==='mandates'} onClick={()=>{setTab('mandates');setMandatesVisited(true)}}><OfficeIcon name="person"/> Mandat aktif</button>
      </div>
      <div className="native-ops-body" hidden={tab!=='invitations'}>
        <MandateInvitations key={'invitations:' + mandate.id} mandate={mandate} handoverRevision={handoverRevision} />
      </div>
      {mandatesVisited&&<div className="native-ops-body" hidden={tab!=='mandates'}>
        <MandatePanel key={'mandates:' + mandate.id} mandate={mandate} onHandover={()=>setHandoverRevision(value=>value+1)} />
      </div>}
    </>}
  </section>
}

function HandoverValidity({mandateId,invitationId,replacesMandateId}:{
  mandateId:string;invitationId:string;replacesMandateId:string
}) {
  const [includePredecessor,setIncludePredecessor]=useState(true)
  const check=useOfficePage(delegatedHandoverContinuityPath(mandateId,invitationId,includePredecessor),delegatedHandoverContinuity)
  // Older versions reject the opt-in query. Never retry with another scope or after a denial.
  const legacyFallback=includePredecessor&&check.status===400
  useEffect(()=>{if(legacyFallback)setIncludePredecessor(false)},[legacyFallback])
  const proof=check.page?.invitationId===invitationId?check.page:undefined
  const accepted=proof?.state==='accepted_active'||proof?.state==='accepted_inactive'
  const transition=proof?.transition
  const predecessor=transition?.predecessor?.mandateId===replacesMandateId?transition.predecessor:undefined
  return <div className="desk-page-description" role="status" aria-label="Status akses penerus">
    {check.loading||legacyFallback?'Memeriksa akses penerus…'
      :proof?.state==='accepted_active'&&proof.activeUntil?<p>Akses penerus aktif saat diperiksa <time dateTime={proof.observedAt}>{formatWib(proof.observedAt)}</time>.
        Batas akses tercatat <time dateTime={proof.activeUntil}>{formatWib(proof.activeUntil)}</time>.</p>
      :proof?.state==='accepted_inactive'?<p>Akses penerus tidak aktif saat diperiksa <time dateTime={proof.observedAt}>{formatWib(proof.observedAt)}</time>.</p>
      :<p>Status akses penerus belum dapat dikonfirmasi. Riwayat penerimaan bukan bukti akses aktif.</p>}
    {accepted&&<p>
      {predecessor?.state==='replaced'?'Mandat sebelumnya sudah digantikan saat serah terima.'
        :predecessor?.state==='inactive'?'Mandat sebelumnya tidak aktif saat diperiksa; penggantian belum terkonfirmasi.'
        :predecessor?.state==='active'?'Mandat sebelumnya masih aktif saat diperiksa.'
        :'Status mandat sebelumnya belum dapat dikonfirmasi.'}
      {predecessor&&transition?.acceptedAt&&<> Diterima <time dateTime={transition.acceptedAt}>{formatWib(transition.acceptedAt)}</time>.</>}
    </p>}
  </div>
}

function MandateInvitations({ mandate, handoverRevision }: { mandate: AccessMandate; handoverRevision: number }) {
  const [scopes, setScopes] = useState<DelegationScopes>()
  const [list, setList] = useState<DelegatedInvitationList>()
  const [historyFilter,setHistoryFilter]=useState<HandoverHistoryFilter>('all')
  const [check,setCheck]=useState<{id:string;revision:number}>()
  const [role, setRole] = useState('')
  const [creating, setCreating] = useState(false)
  const [issued, setIssued] = useState<{ id: string; url: string; expiresAt: string }>()
  const [confirming, setConfirming] = useState<string>()
  const [loading, setLoading] = useState(true)
  const [mutating, setMutating] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [message, setMessage] = useState('')
  const base = delegationPath(mandate.id)
  const selected = scopes?.roles.find((option) => option.role === role) ?? scopes?.roles[0]
  const scopeRequired = selected?.scope === 'event' || selected?.scope === 'division'
  const busy = loading || mutating

  useEffect(() => {
    const controller = new AbortController()
    const options = { cache: 'no-store', signal: controller.signal } as const
    void (async () => {
      try {
        const [scopeResponse, listResponse] = await Promise.all([
          fetch(base + '/scopes', options),
          fetch(base + '/invitations', options),
        ])
        if (controller.signal.aborted) return
        if ([scopeResponse, listResponse].some(({ status }) => [401,403,404].includes(status))) {
          setIssued(undefined);setConfirming(undefined);setCreating(false)
        }
        if (!scopeResponse.ok || !listResponse.ok) throw new Error('Undangan tidak tersedia')
        const [available, history] = await Promise.all([scopeResponse.json(), listResponse.json()])
        if (controller.signal.aborted) return
        setScopes(delegationScopes.parse(available))
        setList(delegatedInvitationList.parse(history))
      } catch {
        if (controller.signal.aborted) return
        setScopes(undefined)
        setList(undefined)
        setMessage('Undangan tidak dapat dimuat. Periksa sesi dan mandat, lalu coba lagi.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })()
    return () => controller.abort()
  }, [attempt, base, handoverRevision])

  function refresh() {
    setCheck(undefined)
    setLoading(true)
    setAttempt((value) => value + 1)
  }

  async function loadPage(kind: 'scopes' | 'invitations') {
    setMutating(true)
    setMessage('')
    try {
      if (kind === 'scopes' && scopes?.next) {
        const response = await fetch(base + '/scopes?' + new URLSearchParams({ after: scopes.next }), { cache: 'no-store' })
        if (!response.ok) throw new Error('Cannot load scopes')
        const page = delegationScopes.parse(await response.json())
        setScopes({ ...page, options: [...scopes.options, ...page.options] })
      }
      if (kind === 'invitations' && list?.next) {
        const query = new URLSearchParams({ beforeAt: list.next.at, beforeId: list.next.id })
        const response = await fetch(base + '/invitations?' + query, { cache: 'no-store' })
        if ([401,403,404].includes(response.status)) {
          setList(undefined);setScopes(undefined);setIssued(undefined);setConfirming(undefined);setCreating(false)
          setMessage('Akses undangan berubah. Muat ulang daftar.');return
        }
        if (!response.ok) throw new Error('Cannot load invitations')
        const page = delegatedInvitationList.parse(await response.json())
        setList({ ...page, entries: [...list.entries, ...page.entries] })
      }
    } catch {
      setMessage('Halaman berikutnya belum dapat dimuat. Coba lagi.')
    } finally {
      setMutating(false)
    }
  }

  async function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !selected) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const expiresAt = new Date(String(fields.get('membershipExpiresAt')))
    const expiry = expiresAt.valueOf()
    if (!Number.isFinite(expiry) || expiry <= Date.now() || expiry > Date.parse(mandate.expiresAt)) {
      setMessage('Pilih akhir akses di masa depan dalam batas mandat Anda.')
      return
    }

    const input = delegatedInvitationCreate.safeParse({
      email: fields.get('email'),
      role: selected.role,
      scopeId: scopeRequired ? fields.get('scope') : null,
      membershipExpiresAt: expiresAt.toISOString(),
    } satisfies Record<keyof DelegatedInvitationCreate, unknown>)
    if (!input.success) {
      setMessage('Periksa email, jabatan, cakupan dan waktu akhir akses.')
      return
    }

    setMutating(true)
    setMessage('')
    try {
      const response = await fetch(base + '/invitations', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input.data),
      })
      if (!response.ok) {
        setMessage(response.status === 409
          ? 'Undangan sejenis masih aktif atau cakupan dan masa akses sudah berubah.'
          : 'Undangan belum dapat dibuat. Periksa sesi dan mandat Anda.')
        return
      }
      const result = delegatedInvitationIssued.parse(await response.json())
      const url = new URL(window.location.pathname, window.location.origin)
      url.hash = new URLSearchParams({ undangan: result.token }).toString()
      setIssued({ id: result.id, url: url.href, expiresAt: result.expiresAt })
      setCreating(false)
      form.reset()
      refresh()
    } catch {
      setMessage('Pembuatan undangan belum dapat dikonfirmasi. Periksa riwayat sebelum mencoba lagi.')
    } finally {
      setMutating(false)
    }
  }

  async function revoke(id: string) {
    if (busy) return
    setMutating(true)
    setMessage('')
    try {
      const response = await fetch(base + '/invitations/' + encodeURIComponent(id), { method: 'DELETE' })
      if (!response.ok) {
        setMessage('Undangan tidak dapat ditarik. Periksa status terbaru dan mandat Anda.')
        refresh()
        return
      }
      if (issued?.id === id) setIssued(undefined)
      setMessage('Undangan ditarik.')
      refresh()
    } catch {
      setMessage('Penarikan undangan belum dapat dikonfirmasi. Periksa riwayat.')
    } finally {
      setConfirming(undefined)
      setMutating(false)
    }
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setMessage('Tautan undangan disalin.')
    } catch {
      setMessage('Salin secara manual dari kolom tautan undangan.')
    }
  }

  const continuity=list&&!loading?handoverContinuity(list.entries,historyFilter):undefined
  return (
    <>
      {!creating && message && <p className="agenda-caption" role="status">{message}</p>}
      {loading && <DeskState kind="loading" title="Memuat undangan…"/>}
      {!loading && !scopes && <button type="button" onClick={refresh}>Coba muat ulang</button>}

      {selected && (
        <NativeSheet open={creating} title="Buat undangan" onClose={()=>{if(!mutating){setCreating(false);setMessage('')}}}>
        <form className="agenda-editor native-ops-form" onSubmit={issue}>
          {message && <p className="agenda-caption" role="status">{message}</p>}
          <div className="agenda-fields">
            <label>Email penerima<input required name="email" type="email" maxLength={254} autoComplete="off" /></label>
            <label>Jabatan penerima
              <select value={selected.role} onChange={(event) => setRole(event.target.value)}>
                {scopes?.roles.map((entry) => <option key={entry.role} value={entry.role}>{roleNames[entry.role]}</option>)}
              </select>
            </label>
            {scopeRequired && (
              <label>{selected.scope === 'event' ? 'Event penugasan' : 'Divisi penugasan'}
                <select key={selected.scope} name="scope" defaultValue="" required>
                  <option value="" disabled>{scopes?.options.length ? 'Pilih cakupan' : 'Belum ada cakupan tersedia'}</option>
                  {scopes?.options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                </select>
              </label>
            )}
            <label>Akhir akses (waktu perangkat)
              <input required name="membershipExpiresAt" type="datetime-local" aria-describedby="invitation-expiry" />
            </label>
          </div>
          <p id="invitation-expiry">Batas mandat Anda {dateTime.format(new Date(mandate.expiresAt))}. Tautan berlaku paling lama 24 jam.</p>
          <div className="agenda-actions">
            <button type="submit" className="agenda-primary" disabled={busy || (scopeRequired && !scopes?.options.length)}>Buat tautan undangan</button>
            {scopeRequired && scopes?.next && <button type="button" onClick={() => void loadPage('scopes')} disabled={busy}>Muat cakupan lain</button>}
          </div>
        </form>
        </NativeSheet>
      )}
      {issued && (
        <div className="agenda-editor desk-admin-token native-ops-note">
          <label>Tautan undangan<input readOnly value={issued.url} onFocus={(event) => event.currentTarget.select()} /></label>
          <p>Bagikan langsung kepada penerima. Tautan berlaku sampai {dateTime.format(new Date(issued.expiresAt))} dan hanya tampil di panel ini setelah dibuat.</p>
          <div className="agenda-actions">
            <button type="button" onClick={() => void copyLink(issued.url)}>Salin tautan</button>
            <button type="button" onClick={() => setIssued(undefined)}>Sembunyikan tautan</button>
          </div>
        </div>
      )}
      {!list&&selected && <button type="button" className="agenda-primary" disabled={busy} onClick={()=>{setMessage('');setCreating(true)}}>Buat undangan</button>}
      {list&&continuity&& (
        <section className="agenda-list mandate-view" aria-labelledby="invitation-history">
          <div className="native-ops-toolbar">
            <h3 id="invitation-history">Riwayat undangan</h3>
            {selected && <button type="button" className="agenda-primary" disabled={busy} onClick={()=>{setMessage('');setCreating(true)}}>Buat undangan</button>}
            <button type="button" disabled={busy} onClick={() => { setMessage(''); refresh() }}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Perbarui riwayat</span></button>
          </div>
          {list.entries.length>0&&<section className="mandate-card" aria-label="Status serah terima pada riwayat yang dimuat">
            <p><strong>Serah terima jabatan</strong></p>
            <p>{continuity.pending} menunggu · {continuity.accepted} diterima · {continuity.closed} ditutup tanpa diterima</p>
            <p className="desk-page-description">Riwayat yang dimuat saja. Diterima tidak berarti akses penerus masih aktif.</p>
            <div className="agenda-actions mandate-filter" role="group" aria-label="Filter riwayat undangan">
              <button type="button" aria-pressed={historyFilter==='all'} disabled={busy} onClick={()=>{setCheck(undefined);setHistoryFilter('all')}}>Semua undangan</button>
              <button type="button" aria-pressed={historyFilter==='handover'} disabled={busy} onClick={()=>{setCheck(undefined);setHistoryFilter('handover')}}>Serah terima</button>
              <button type="button" aria-pressed={historyFilter==='pending'} disabled={busy} onClick={()=>{setCheck(undefined);setHistoryFilter('pending')}}>Menunggu penerus</button>
            </div>
          </section>}
          {!continuity.visible.length&&<DeskState kind="empty" title={list.entries.length?'Tidak ada serah terima dalam pilihan ini.':'Belum ada undangan dari mandat ini.'}
            detail={list.next?'Masih ada halaman riwayat berikutnya.':undefined}/>}
          <ul className="native-ops-list mandate-list">
            {continuity.visible.map((entry) => (
              <li className="agenda-item desk-admin-row desk-admin-access-row mandate-row" key={entry.id}>
                <div>
                  <h4>{entry.email}</h4>
                  <p>{[roleNames[entry.role], entry.eventName, entry.divisionName].filter(Boolean).join(' · ')}</p>
                  {entry.replacesMandateId && <p>Serah terima jabatan{entry.status==='active'&&<> · Tautan sampai <time dateTime={entry.expiresAt}>{formatWib(entry.expiresAt)}</time></>}</p>}
                  <p><span className="desk-tag">{statusNames[entry.status]}</span> · Akhir akses {dateTime.format(new Date(entry.membershipExpiresAt))}</p>
                </div>
                {entry.replacesMandateId&&entry.status==='accepted'&&<div>
                  <div className="agenda-actions mandate-row-actions">
                    <button type="button" disabled={busy} onClick={()=>setCheck(previous=>({id:entry.id,revision:(previous?.revision??0)+1}))}>
                      Periksa akses penerus
                    </button>
                  </div>
                  {check?.id===entry.id&&<HandoverValidity key={check.revision} mandateId={mandate.id} invitationId={entry.id}
                    replacesMandateId={entry.replacesMandateId}/>}
                </div>}
                {entry.status === 'active' && (
                  <div className="agenda-actions mandate-row-actions">
                    {confirming === entry.id ? (
                      <>
                        <button type="button" disabled={busy} onClick={() => void revoke(entry.id)}>Ya, tarik undangan</button>
                        <button type="button" disabled={busy} onClick={() => setConfirming(undefined)}>Batal</button>
                      </>
                    ) : (
                      <button className="mandate-danger" type="button" disabled={busy} onClick={() => setConfirming(entry.id)}>Tarik undangan</button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {list.next && <button type="button" disabled={busy} onClick={() => void loadPage('invitations')}>Muat riwayat lainnya</button>}
        </section>
      )}
    </>
  )
}
