import { committeeInvitationCreate, delegatedInvitationIssued } from '@ayn/contracts'
import type { CommitteeDivisionsPage } from '@ayn/contracts'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { roleNames } from './access-labels'

const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export function CommitteeInvitation({ endpoint, role, division }: {
  endpoint: string
  role: NonNullable<CommitteeDivisionsPage['invitationRole']>
  division?: { id: string; name: string }
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [issued, setIssued] = useState<{ link: string; expiresAt: string }>()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    const expiry = new Date(String(fields.get('membershipExpiresAt')))
    const input = committeeInvitationCreate.safeParse({
      email: fields.get('email'), divisionId: role === 'division_lead' ? division?.id : null,
      membershipExpiresAt: expiry.valueOf() > Date.now() ? expiry.toISOString() : '',
    })
    if (!input.success) { setError('Periksa email, divisi, dan tanggal akhir mandat.'); return }
    setError('')
    setBusy(true)
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input.data),
      })
      if (!response.ok) {
        setError(response.status === 409
          ? 'Periksa masa mandat, status event, atau undangan yang sudah diterbitkan di Undangan Tim.'
          : 'Undangan belum dapat dibuat. Periksa akses dan isian Anda.')
        return
      }
      const result = delegatedInvitationIssued.parse(await response.json())
      const link = new URL(window.location.pathname, window.location.origin)
      link.hash = new URLSearchParams({ undangan: result.token }).toString()
      setIssued({ link: link.href, expiresAt: result.expiresAt })
    } catch {
      setError('Pembuatan belum dapat dikonfirmasi. Periksa riwayat di Undangan Tim.')
    } finally {
      setBusy(false)
    }
  }

  if (role === 'division_lead' && !division) return <p className="agenda-caption">Pilih divisi untuk mengundang ketua divisi.</p>

  return <div className="agenda-actions">
    <button type="button" aria-expanded={open} disabled={busy} onClick={() => {
      setOpen(!open)
      setIssued(undefined)
      setError('')
    }}>{open ? 'Tutup undangan kepanitiaan' : 'Undang ' + roleNames[role].toLowerCase()}</button>
    {open && (issued ? (
      <div className="agenda-editor native-ops-form w-full">
        <label>Tautan undangan kepanitiaan<input readOnly value={issued.link} onFocus={(event) => event.currentTarget.select()} /></label>
        <p>Salin dan bagikan kepada penerima. Tautan sekali pakai berlaku sampai {dateTime.format(new Date(issued.expiresAt))}.</p>
      </div>
    ) : (
      <form className="agenda-editor native-ops-form w-full" onSubmit={submit}>
        <h5 className="font-semibold">{roleNames[role]}{role === 'division_lead' && division ? ' · ' + division.name : ''}</h5>
        <div className="agenda-fields">
          <label>Email calon panitia<input name="email" type="email" maxLength={254} required disabled={busy} /></label>
          <label>Akhir mandat kepanitiaan (waktu perangkat)<input name="membershipExpiresAt" type="datetime-local" required disabled={busy} /></label>
        </div>
        {error && <p role="alert">{error}</p>}
        <button className="agenda-primary" disabled={busy} type="submit">Buat undangan kepanitiaan</button>
      </form>
    ))}
  </div>
}
