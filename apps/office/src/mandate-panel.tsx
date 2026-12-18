import { delegatedMandateList, delegationPath } from '@ayn/contracts'
import type { DelegatedMandateList } from '@ayn/contracts'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { roleNames } from './access-labels'
import type { AccessMandate } from './access-labels'

type Member = DelegatedMandateList['entries'][number]
type Change = { member: Member; action: 'renew' | 'revoke' }
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export function MandatePanel({ mandate }: { mandate: AccessMandate }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="mandate-panel" aria-labelledby="mandate-title">
      <div className="agenda-heading">
        <h3 id="mandate-title">Mandat anggota aktif</h3>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Tutup daftar mandat' : 'Kelola mandat aktif'}
        </button>
      </div>
      {open && <MandateList mandate={mandate} />}
    </section>
  )
}

function MandateList({ mandate }: { mandate: AccessMandate }) {
  const [page, setPage] = useState<DelegatedMandateList>()
  const [after, setAfter] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  const [change, setChange] = useState<Change>()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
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

  async function apply(event: FormEvent<HTMLFormElement>, selected: Change) {
    event.preventDefault()
    if (saving || loading) return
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
      <p>Kelola mandat yang langsung berada di bawah mandat Anda.</p>
      {loading && <p role="status">Memuat mandat…</p>}
      {message && <p role="status">{message}</p>}
      <div className="agenda-actions">
        <button type="button" disabled={loading || saving} onClick={() => load()}>Muat ulang mandat</button>
        {page?.next && <button type="button" disabled={loading || saving} onClick={() => load(page.next ?? undefined)}>Halaman berikutnya</button>}
      </div>
      {page && !loading && (page.entries.length ? (
        <ul className="agenda-list mt-3">
          {page.entries.map((member) => (
            <li className="agenda-item" key={member.id}>
              <div>
                <h4>{member.email}</h4>
                <p>{[roleNames[member.role], member.eventName, member.divisionName].filter(Boolean).join(' · ')}</p>
                <p>Akhir mandat <time dateTime={member.expiresAt}>{dateTime.format(new Date(member.expiresAt))}</time></p>
              </div>
              {change?.member.id === member.id ? (
                <form className="agenda-editor w-full" onSubmit={(event) => void apply(event, change)}>
                  {change.action === 'renew' ? (
                    <>
                      <label>Akhir mandat baru (waktu perangkat)<input name="expiresAt" type="datetime-local" required /></label>
                      <p>Batas mandat Anda {dateTime.format(new Date(mandate.expiresAt))}.</p>
                    </>
                  ) : <p>Pencabutan mengakhiri akses dari mandat ini dan seluruh mandat turunannya. Riwayat tetap tersimpan.</p>}
                  <div className="agenda-actions">
                    <button className="agenda-primary" type="submit" disabled={saving}>
                      {change.action === 'renew' ? 'Simpan perpanjangan' : 'Ya, cabut mandat'}
                    </button>
                    <button type="button" disabled={saving} onClick={() => setChange(undefined)}>Batal</button>
                  </div>
                </form>
              ) : (
                <div className="agenda-actions">
                  <button type="button" disabled={saving} onClick={() => setChange({ member, action: 'renew' })}>Perpanjang mandat</button>
                  <button type="button" disabled={saving} onClick={() => setChange({ member, action: 'revoke' })}>Cabut mandat</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : <p>Halaman ini tidak memuat mandat turunan aktif.</p>)}
    </>
  )
}
