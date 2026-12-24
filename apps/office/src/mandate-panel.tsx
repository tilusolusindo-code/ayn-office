import {OfficeIcon} from './office-icon'
import {DeskState} from './desk-system'
import {NativeSheet} from './native-ui'
import {mandatesEndingWithin,summarizeMandates} from './mandate-brief'
import type {MandateBriefFilter} from './mandate-brief'
import { delegatedInvitationIssued, delegatedMandateHandover, delegatedMandateList, delegatedMandateRoleChange, delegationPath } from '@ayn/contracts'
import type { DelegatedMandateList } from '@ayn/contracts'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { roleNames } from './access-labels'
import type { AccessMandate } from './access-labels'

type Member = DelegatedMandateList['entries'][number]
type Change = { member: Member; action: 'renew' | 'revoke' | 'handover' | 'role' }
// Roles an owner can give at workspace level; the server re-checks this against the delegation rules.
const workspaceRoles = ['assistant', 'administrator', 'treasurer'] as const
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

type MandatePanelProps = { mandate: AccessMandate; onHandover: () => void }

export function MandatePanel({ mandate, onHandover }: MandatePanelProps) {
  return <section className="native-ops-body" aria-labelledby="mandate-title">
    <h3 id="mandate-title">Mandat anggota aktif</h3>
    <MandateList mandate={mandate} onHandover={onHandover} />
  </section>
}

function MandateList({ mandate, onHandover }: MandatePanelProps) {
  const [page, setPage] = useState<DelegatedMandateList>()
  const [after, setAfter] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  const [filter,setFilter]=useState<MandateBriefFilter>('all')
  const [asOf,setAsOf]=useState(0)
  const [change, setChange] = useState<Change>()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [handoverLink, setHandoverLink] = useState<string>()
  const [wholeTree, setWholeTree] = useState(false)
  const isOwner = mandate.role === 'owner'
  const path = delegationPath(mandate.id) + '/mandates'

  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams({includeSummary:'yes',...(isOwner&&wholeTree?{view:'tree'}:{}),...(after?{after}:{})})
    void (async () => {
      try {
        const options={cache:'no-store',signal:controller.signal} as const
        let response = await fetch(path+'?'+query,options)
        // Individual workers can still be on the legacy request contract during handoff.
        if(response.status===400&&!controller.signal.aborted){
          response=await fetch(path+(after?'?'+new URLSearchParams({after}):''),options)
        }
        if (!response.ok) throw new Error('Mandates unavailable')
        const next = delegatedMandateList.parse(await response.json())
        if (!controller.signal.aborted) {setAsOf(next.summary ? Date.parse(next.summary.observedAt) : Date.now());setPage(next)}
      } catch {
        if (!controller.signal.aborted) {
          setPage(undefined)
          setMessage('Mandat tidak dapat dimuat. Periksa sesi dan coba lagi.')
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })()
    return () => controller.abort()
  }, [after, attempt, path, isOwner, wholeTree])

  function load(cursor?: string) {
    setMessage('')
    setChange(undefined)
    setLoading(true)
    setAfter(cursor)
    setAttempt((current) => current + 1)
  }

  async function issueHandover(form: HTMLFormElement, member: Member) {
    const input = delegatedMandateHandover.safeParse({
      email: new FormData(form).get('email'), expectedExpiresAt: member.expiresAt,
    })
    if (!input.success) {
      setMessage('Periksa alamat email penerus.')
      return
    }
    setSaving(true)
    setMessage('')
    try {
      const response = await fetch(path + '/' + encodeURIComponent(member.id) + '/handover', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input.data),
      })
      if (response.status !== 201) {
        setMessage(response.status === 409
          ? 'Serah terima belum dapat dibuat. Periksa penerus, undangan tertunda, dan masa mandat.'
          : 'Periksa sesi dan status mandat sebelum membuat serah terima.')
        return
      }
      const { token } = delegatedInvitationIssued.parse(await response.json())
      const url = new URL(window.location.pathname, window.location.origin)
      url.hash = new URLSearchParams({ undangan: token }).toString()
      setHandoverLink(url.href)
      setChange(undefined)
      setMessage('Tautan serah terima dibuat. Mandat lama berlaku sampai penerus menerima undangan.')
      onHandover()
    } catch {
      setMessage('Pembuatan serah terima belum dapat dikonfirmasi. Periksa riwayat undangan.')
    } finally {
      setSaving(false)
    }
  }

  async function changeRole(form: HTMLFormElement, member: Member) {
    const input = delegatedMandateRoleChange.safeParse({ expectedRole: member.role, role: new FormData(form).get('role') })
    if (!input.success || input.data.role === member.role) {
      setMessage('Pilih peran baru yang berbeda.')
      return
    }
    setSaving(true)
    setMessage('')
    try {
      const response = await fetch(path + '/' + encodeURIComponent(member.id) + '/role', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input.data),
      })
      if (response.status === 204) {
        setChange(undefined)
        setLoading(true)
        setAttempt(current => current + 1)
        setMessage('Peran diubah. Anggota perlu memuat ulang aplikasi untuk melihat peran baru.')
        return
      }
      const code = response.status === 409 ? (await response.json().catch(() => null))?.error?.code : undefined
      setMessage(code === 'has_children'
        ? 'Anggota ini masih punya bawahan aktif. Cabut atau pindahkan bawahannya lebih dulu.'
        : response.status === 409
          ? 'Peran atau mandat sudah berubah, atau anggota sudah memegang peran itu. Muat ulang daftar.'
          : 'Peran tidak dapat diubah. Periksa sesi dan peran yang dipilih.')
    } catch {
      setMessage('Hasil perubahan peran belum dapat dikonfirmasi. Muat ulang daftar.')
    } finally {
      setSaving(false)
    }
  }

  async function apply(event: FormEvent<HTMLFormElement>, selected: Change) {
    event.preventDefault()
    if (saving || loading) return
    if (selected.action === 'role') return changeRole(event.currentTarget, selected.member)
    if (selected.action === 'handover') return issueHandover(event.currentTarget, selected.member)
    let request: RequestInit = { method: 'DELETE' }
    let newExpiry: string | undefined
    if (selected.action === 'renew') {
      const raw = new FormData(event.currentTarget).get('expiresAt')
      const next = new Date(String(raw)).valueOf()
      if (!Number.isFinite(next) || next <= Date.parse(selected.member.expiresAt) || next > Date.parse(mandate.expiresAt)) {
        setMessage('Pilih akhir akses setelah masa berlaku sebelumnya dan dalam batas mandat Anda.')
        return
      }
      newExpiry = new Date(next).toISOString()
      request = {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedExpiresAt: selected.member.expiresAt, expiresAt: newExpiry }),
      }
    }

    setSaving(true)
    setMessage('')
    try {
      const response = await fetch(path + '/' + encodeURIComponent(selected.member.id), request)
      if (response.ok) {
        setAsOf(Date.now())
        setChange(undefined)
        setPage((current) => current && ({
          ...current,
          summary: undefined, // Do not present snapshot totals as current after a mutation.
          entries: newExpiry
            ? current.entries.map((entry) => entry.id === selected.member.id ? { ...entry, expiresAt: newExpiry } : entry)
            : current.entries.filter((entry) => entry.id !== selected.member.id),
        }))
        setLoading(true)
        setAttempt(current => current + 1)
        setMessage(newExpiry ? 'Mandat diperpanjang.' : 'Mandat dicabut.')
      } else if (response.status === 404 || response.status === 409) {
        setPage(undefined)
        setChange(undefined)
        setMessage('Mandat atau masa berlakunya sudah berubah. Muat ulang daftar.')
      } else {
        setMessage('Perubahan tidak tersimpan. Periksa sesi dan coba lagi.')
      }
    } catch {
      setMessage('Hasil perubahan belum dapat dikonfirmasi. Muat ulang daftar.')
    } finally {
      setSaving(false)
    }
  }

  const visible=page?(filter==='all'?page.entries:mandatesEndingWithin(page.entries,asOf,filter==='week'?7:30)):[]
  const summary=page?summarizeMandates(page.entries,asOf):undefined
  const filteredLabel=filter==='week'?'7 hari':'30 hari'
  return (
    <div className="mandate-view">
      {loading && <DeskState kind="loading" title="Memuat mandat…"/>}
      {!change&&message&&<p className="mandate-notice" role="status">{message}</p>}
      {handoverLink && (
        <div className="agenda-editor native-ops-form">
          <label>Tautan serah terima<input readOnly value={handoverLink} onFocus={(event) => event.currentTarget.select()} /></label>
          <p>Bagikan tautan hanya kepada penerus. Tautan dapat ditarik melalui riwayat undangan.</p>
          <div className="agenda-actions">
            <button type="button" onClick={async () => {
              try {
                await navigator.clipboard.writeText(handoverLink)
                setMessage('Tautan serah terima disalin.')
              } catch {
                setMessage('Salin tautan secara manual dari kolom serah terima.')
              }
            }}>Salin tautan serah terima</button>
            <button type="button" onClick={() => setHandoverLink(undefined)}>Sembunyikan tautan serah terima</button>
          </div>
        </div>
      )}
      <div className="agenda-actions mandate-toolbar">
        {isOwner && <button type="button" aria-pressed={wholeTree} disabled={loading || saving} onClick={() => { setWholeTree(current => !current); load() }}>Tampilkan semua bawahan</button>}
        <button type="button" disabled={loading || saving} onClick={() => load()}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Muat ulang mandat</span></button>
        {page?.next && <button type="button" disabled={loading || saving} onClick={() => load(page.next ?? undefined)}>Halaman berikutnya</button>}
      </div>
      {page?.summary&&!loading&&<section className="mandate-card" aria-label="Ringkasan mandat langsung">
        <p><strong>{page.summary.active} mandat langsung aktif</strong></p>
        <p>Berakhir dalam 7 hari: {page.summary.endingWithin7Days} · 30 hari: {page.summary.endingWithin30Days}</p>
        <p className="desk-page-description">Semua halaman dalam mandat ini · Per <time dateTime={page.summary.observedAt}>{dateTime.format(new Date(page.summary.observedAt))}</time></p>
      </section>}
      {summary&&!loading&&summary.visible>0&&<>
        <section className="mandate-card" aria-label="Ringkasan halaman mandat">
          <p><strong>{summary.visible} mandat langsung di halaman ini</strong></p>
          <p>{summary.byRole.map(([role,count])=>count+' '+roleNames[role]).join(' · ')}</p>
          <p className="desk-page-description">Dihitung per <time dateTime={new Date(asOf).toISOString()}>{dateTime.format(new Date(asOf))}</time> ({page?.summary?'waktu server':'waktu perangkat'}). Bukan total anggota.</p>
        </section>
        <div className="agenda-actions mandate-filter" role="group" aria-label="Tenggat mandat pada halaman ini">
          <button type="button" aria-pressed={filter==='all'} disabled={saving} onClick={()=>setFilter('all')}>Semua</button>
          <button type="button" aria-pressed={filter==='week'} disabled={saving} onClick={()=>setFilter('week')}>7 hari · {summary.week}</button>
          <button type="button" aria-pressed={filter==='month'} disabled={saving} onClick={()=>setFilter('month')}>30 hari · {summary.month}</button>
        </div>
      </>}
      {page && !loading && (visible.length ? (
        <ul className="agenda-list native-ops-list mandate-list">
          {visible.map((member) => (
            <li className="agenda-item desk-admin-row desk-admin-access-row mandate-row" key={member.id}>
              <div>
                <h4>{member.email}</h4>
                <p>{[roleNames[member.role], member.eventName, member.divisionName].filter(Boolean).join(' · ')}</p>
                <p>Akhir mandat <time dateTime={member.expiresAt}>{dateTime.format(new Date(member.expiresAt))}</time></p>
              </div>
              {change?.member.id === member.id && (
                <NativeSheet open title={change.action==='renew'?'Perpanjang mandat':change.action==='handover'?'Serah terima jabatan':change.action==='role'?'Ubah peran':'Cabut mandat'} description={member.email} onClose={()=>{if(!saving)setChange(undefined)}}>
                <form className="agenda-editor native-ops-form w-full" onSubmit={(event) => void apply(event, change)}>
                  {message&&<p role="status">{message}</p>}
                  {change.action === 'renew' ? (
                    <>
                      <label>Akhir mandat baru (waktu perangkat)<input name="expiresAt" type="datetime-local" required /></label>
                      <p>Batas mandat Anda {dateTime.format(new Date(mandate.expiresAt))}.</p>
                    </>
                  ) : change.action === 'role' ? (
                    <>
                      <label>Peran baru<select name="role" required defaultValue="">
                        <option value="" disabled>Pilih peran</option>
                        {workspaceRoles.filter(role => role !== member.role).map(role => <option key={role} value={role}>{roleNames[role]}</option>)}
                      </select></label>
                      <p>Perubahan berlaku segera, tanpa undangan atau penerimaan. Mandat lama ditutup, peran baru berada langsung di bawah Anda untuk seluruh ruang kerja, dan akhir mandat tidak berubah. Jika anggota masih punya bawahan aktif, perubahan ditolak. Pastikan Anda sudah membicarakannya dengan anggota ini.</p>
                    </>
                  ) : change.action === 'handover' ? (
                    <>
                      <label>Email penerus<input required name="email" type="email" maxLength={254} autoComplete="off" /></label>
                      <p>Saat penerus menerima undangan, akses jabatan lama berakhir dan mandat turunan aktif beralih ke penerus dengan tanggal akhir masing-masing.</p>
                    </>
                  ) : <p>Pencabutan mengakhiri akses dari mandat ini dan seluruh mandat turunannya. Riwayat tetap tersimpan.</p>}
                  <div className="agenda-actions">
                    <button className="agenda-primary" type="submit" disabled={saving}>
                      {change.action === 'renew' ? 'Simpan perpanjangan' : change.action === 'handover' ? 'Buat tautan serah terima' : change.action === 'role' ? 'Ya, ubah peran' : 'Ya, cabut mandat'}
                    </button>
                    <button type="button" disabled={saving} onClick={() => setChange(undefined)}>Batal</button>
                  </div>
                </form>
                </NativeSheet>
              )}
                <div className="agenda-actions mandate-row-actions">
                  <button type="button" disabled={saving} onClick={() => setChange({ member, action: 'renew' })}>Perpanjang mandat</button>
                  <button type="button" disabled={saving} onClick={() => setChange({ member, action: 'handover' })}>Serah terima jabatan</button>
                  {isOwner && <button type="button" disabled={saving} onClick={() => setChange({ member, action: 'role' })}>Ubah peran</button>}
                  <button className="mandate-danger" type="button" disabled={saving} onClick={() => setChange({ member, action: 'revoke' })}>Cabut mandat</button>
                </div>
            </li>
          ))}
        </ul>
      ) : <DeskState kind="empty" title={page.entries.length===0?'Halaman ini tidak memuat mandat turunan aktif.':'Tidak ada mandat yang berakhir dalam '+filteredLabel+' pada halaman ini.'} detail={page.next?'Masih ada halaman berikutnya.':undefined}/>)}
    </div>
  )
}
