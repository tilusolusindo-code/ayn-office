import {DeskState} from './desk-system'
import {NativeSheet} from './native-ui'
import { delegatedInvitationIssued, delegatedMandateHandover, delegatedMandateList, delegationPath } from '@ayn/contracts'
import type { DelegatedMandateList } from '@ayn/contracts'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { roleNames } from './access-labels'
import type { AccessMandate } from './access-labels'

type Member = DelegatedMandateList['entries'][number]
type Change = { member: Member; action: 'renew' | 'revoke' | 'handover' }
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

type MandatePanelProps = { mandate: AccessMandate; onHandover: () => void }

export function MandatePanel({ mandate, onHandover }: MandatePanelProps) {
  const [open, setOpen] = useState(false)
  return (
    <section className="mandate-panel desk-admin-mandates" aria-labelledby="mandate-title">
      <div className="agenda-heading">
        <h3 id="mandate-title">Mandat anggota aktif</h3>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Tutup daftar mandat' : 'Kelola mandat aktif'}
        </button>
      </div>
      {open && <MandateList mandate={mandate} onHandover={onHandover} />}
    </section>
  )
}

function MandateList({ mandate, onHandover }: MandatePanelProps) {
  const [page, setPage] = useState<DelegatedMandateList>()
  const [after, setAfter] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  const [change, setChange] = useState<Change>()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [handoverLink, setHandoverLink] = useState<string>()
  const path = delegationPath(mandate.id) + '/mandates'

  useEffect(() => {
    const controller = new AbortController()
    const query = after ? '?' + new URLSearchParams({ after }) : ''
    void (async () => {
      try {
        const response = await fetch(path + query, { cache: 'no-store', signal: controller.signal })
        if (!response.ok) throw new Error('Mandates unavailable')
        const next = delegatedMandateList.parse(await response.json())
        if (!controller.signal.aborted) setPage(next)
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
  }, [after, attempt, path])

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

  async function apply(event: FormEvent<HTMLFormElement>, selected: Change) {
    event.preventDefault()
    if (saving || loading) return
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
        setChange(undefined)
        setPage((current) => current && ({
          ...current,
          entries: newExpiry
            ? current.entries.map((entry) => entry.id === selected.member.id ? { ...entry, expiresAt: newExpiry } : entry)
            : current.entries.filter((entry) => entry.id !== selected.member.id),
        }))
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

  return (
    <>
      <p className="desk-admin-note">Daftar ini terbatas pada mandat di bawah kewenangan Anda.</p>
      {loading && <DeskState kind="loading" title="Memuat mandat…"/>}
      {!change&&message&&<p role="status">{message}</p>}
      {handoverLink && (
        <div className="agenda-editor">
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
      <div className="agenda-actions">
        <button type="button" disabled={loading || saving} onClick={() => load()}>Muat ulang mandat</button>
        {page?.next && <button type="button" disabled={loading || saving} onClick={() => load(page.next ?? undefined)}>Halaman berikutnya</button>}
      </div>
      {page && !loading && (page.entries.length ? (
        <ul className="agenda-list desk-worklist">
          {page.entries.map((member) => (
            <li className="agenda-item desk-admin-row desk-admin-access-row" key={member.id}>
              <div>
                <h4>{member.email}</h4>
                <p>{[roleNames[member.role], member.eventName, member.divisionName].filter(Boolean).join(' · ')}</p>
                <p>Akhir mandat <time dateTime={member.expiresAt}>{dateTime.format(new Date(member.expiresAt))}</time></p>
              </div>
              {change?.member.id === member.id && (
                <NativeSheet open title={change.action==='renew'?'Perpanjang mandat':change.action==='handover'?'Serah terima jabatan':'Cabut mandat'} description={member.email} onClose={()=>{if(!saving)setChange(undefined)}}>
                <form className="agenda-editor w-full" onSubmit={(event) => void apply(event, change)}>
                  {message&&<p role="status">{message}</p>}
                  {change.action === 'renew' ? (
                    <>
                      <label>Akhir mandat baru (waktu perangkat)<input name="expiresAt" type="datetime-local" required /></label>
                      <p>Batas mandat Anda {dateTime.format(new Date(mandate.expiresAt))}.</p>
                    </>
                  ) : change.action === 'handover' ? (
                    <>
                      <label>Email penerus<input required name="email" type="email" maxLength={254} autoComplete="off" /></label>
                      <p>Saat penerus menerima undangan, akses jabatan lama berakhir dan mandat turunan aktif beralih ke penerus dengan tanggal akhir masing-masing.</p>
                    </>
                  ) : <p>Pencabutan mengakhiri akses dari mandat ini dan seluruh mandat turunannya. Riwayat tetap tersimpan.</p>}
                  <div className="agenda-actions">
                    <button className="agenda-primary" type="submit" disabled={saving}>
                      {change.action === 'renew' ? 'Simpan perpanjangan' : change.action === 'handover' ? 'Buat tautan serah terima' : 'Ya, cabut mandat'}
                    </button>
                    <button type="button" disabled={saving} onClick={() => setChange(undefined)}>Batal</button>
                  </div>
                </form>
                </NativeSheet>
              )}
                <div className="agenda-actions">
                  <button type="button" disabled={saving} onClick={() => setChange({ member, action: 'renew' })}>Perpanjang mandat</button>
                  <button type="button" disabled={saving} onClick={() => setChange({ member, action: 'handover' })}>Serah terima jabatan</button>
                  <button type="button" disabled={saving} onClick={() => setChange({ member, action: 'revoke' })}>Cabut mandat</button>
                </div>
            </li>
          ))}
        </ul>
      ) : <DeskState kind="empty" title="Halaman ini tidak memuat mandat turunan aktif."/>)}
    </>
  )
}
