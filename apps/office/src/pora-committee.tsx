import {OfficeIcon} from './office-icon'
import { committeeDivisionCreate, committeeDivisionUpdate, committeeDivisionsPage, committeeHistoryPage, committeeMembersPage } from '@ayn/contracts'
import type { CommitteeDivisionsPage } from '@ayn/contracts'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { roleNames } from './access-labels'
import { useOfficePage } from './office-page'
import { CommitteeInvitation } from './pora-committee-invitation'

const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
type Division = CommitteeDivisionsPage['entries'][number]

export function PoraCommittee({ endpoint, history }: { endpoint: string; history: boolean }) {
  const [after, setAfter] = useState<string>()
  const [division, setDivision] = useState<{ id: string; name: string }>()
  const [editing, setEditing] = useState<string>()
  const [rosterRevision, setRosterRevision] = useState(0)
  const [message, setMessage] = useState('')
  const query = after ? '?' + new URLSearchParams({ after }) : ''
  const divisionsEndpoint = endpoint + '/divisions'
  const { page, loading, error, refresh } = useOfficePage(divisionsEndpoint + query, committeeDivisionsPage)
  const item = page?.entries.find((entry) => entry.id === editing)

  function move(cursor?: string) {
    setEditing(undefined)
    setAfter(cursor)
    refresh()
  }

  function saved(name: string) {
    if (item && division?.id === item.id) setDivision({ id: item.id, name })
    setMessage(item ? 'Nama divisi diperbarui.' : 'Divisi ditambahkan.')
    setEditing(undefined)
    setRosterRevision((value) => value + 1)
    refresh()
  }

  return (
    <section className="ops-committee" aria-label="Struktur kepanitiaan">
      <div className="agenda-heading">
        <h5 className="font-semibold">Divisi kepanitiaan</h5>
        <button type="button" disabled={loading} onClick={() => move()}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Perbarui divisi</span></button>
      </div>
      {loading && <p role="status">Memuat divisi…</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && page && <>
        {page.canManage && <div className="agenda-actions">
          <button type="button" onClick={() => { setMessage(''); setEditing('') }}>Tambah divisi</button>
        </div>}
        {page.entries.length > 0 ? (
          <div className="agenda-actions native-ops-chips" role="group" aria-label="Filter divisi">
            {page.entries.map((item) => (
              <div key={item.id} className="flex flex-wrap gap-1">
                {history ? <span className="px-2 py-2">{item.name}</span> :
                  <button type="button" aria-pressed={division?.id === item.id}
                    onClick={() => setDivision(division?.id === item.id ? undefined : item)}>{item.name}</button>}
                {page.canManage && <button type="button" aria-label={'Ubah nama ' + item.name}
                  onClick={() => { setMessage(''); setEditing(item.id) }}>Ubah nama</button>}
              </div>
            ))}
          </div>
        ) : <p>Belum ada divisi pada cakupan ini.</p>}
        <div className="agenda-actions">
          {after && <button type="button" onClick={() => move()}>Divisi halaman awal</button>}
          {page.next && <button type="button" onClick={() => move(page.next!)}>Divisi berikutnya</button>}
        </div>
        {page.canManage && (editing === '' || item) && (
          <DivisionEditor key={editing} endpoint={divisionsEndpoint} item={item} onSaved={saved} onCancel={() => setEditing(undefined)} />
        )}
      </>}
      {!loading && page?.invitationRole && (
        <CommitteeInvitation key={page.invitationRole === 'division_lead' ? 'division:' + (division?.id ?? '') : page.invitationRole}
          endpoint={endpoint + '/invitations'} role={page.invitationRole} division={division} />
      )}
      {history ? <CommitteeHistory endpoint={endpoint} /> :
        <CommitteeMembers key={rosterRevision + ':' + (division?.id ?? '')} endpoint={endpoint} division={division} clearDivision={() => setDivision(undefined)} />}
    </section>
  )
}

function CommitteeHistory({ endpoint }: { endpoint: string }) {
  const [after, setAfter] = useState<string>()
  const { page, loading, error, refresh } = useOfficePage(endpoint + '/history' + (after ? '?' + new URLSearchParams({ after }) : ''), committeeHistoryPage)
  function move(next?: string) { setAfter(next); refresh() }
  return <section className="mt-4" aria-label="Riwayat kepanitiaan">
    <h5 className="font-semibold">Riwayat kepanitiaan</h5>
    {loading && <p role="status">Memuat riwayat…</p>}
    {error && <p role="alert">{error}</p>}
    {!loading && page && (page.entries.length > 0 ? <ul className="agenda-list native-ops-list">
      {page.entries.map((entry) => <li key={entry.mandateId} className="agenda-item"><div>
        <p className="font-semibold">{entry.email}</p>
        <p>{roleNames[entry.role]} · {entry.divisionName ?? 'Tingkat event'}</p>
        <p>Mulai {dateTime.format(new Date(entry.startsAt))} · Akhir mandat {dateTime.format(new Date(entry.expiresAt))}</p>
        {entry.revokedAt && <p>Ditutup {dateTime.format(new Date(entry.revokedAt))}</p>}
      </div></li>)}
    </ul> : <p>Belum ada riwayat kepanitiaan.</p>)}
    <div className="agenda-actions">
      <button type="button" disabled={loading} onClick={() => move()}>Riwayat halaman awal</button>
      {page?.next && <button type="button" disabled={loading} onClick={() => move(page.next!)}>Riwayat berikutnya</button>}
    </div>
  </section>
}

function DivisionEditor({ endpoint, item, onSaved, onCancel }: {
  endpoint: string; item?: Division; onSaved: (name: string) => void; onCancel: () => void
}) {
  const [id] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const name = new FormData(event.currentTarget).get('name')
    const input = item ? committeeDivisionUpdate.safeParse({ name, version: item.version })
      : committeeDivisionCreate.safeParse({ id, name })
    if (!input.success) { setError('Isi nama divisi yang valid.'); return }
    setBusy(true)
    setError('')
    try {
      const response = await fetch(item ? endpoint + '/' + encodeURIComponent(item.id) : endpoint, {
        method: item ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input.data),
      })
      if (response.ok) onSaved(input.data.name)
      else setError('Divisi belum tersimpan. Periksa perubahan nama, izin dan status event, lalu perbarui daftar.')
    } catch {
      setError('Penyimpanan belum dapat dikonfirmasi. Periksa daftar divisi.')
    } finally {
      setBusy(false)
    }
  }

  return <form className="agenda-editor native-ops-form" onSubmit={submit}>
    <label>Nama divisi<input name="name" defaultValue={item?.name} required maxLength={160} disabled={busy} /></label>
    {error && <p role="alert">{error}</p>}
    <div className="agenda-actions">
      <button type="submit" className="agenda-primary" disabled={busy}>Simpan divisi</button>
      <button type="button" disabled={busy} onClick={onCancel}>Batal</button>
    </div>
  </form>
}

function CommitteeMembers({ endpoint, division, clearDivision }: {
  endpoint: string
  division?: { id: string; name: string }
  clearDivision: () => void
}) {
  const [after, setAfter] = useState<string>()
  const params = new URLSearchParams()
  if (after) params.set('after', after)
  if (division) params.set('divisionId', division.id)
  const { page, loading, error, refresh } = useOfficePage(endpoint + '/members?' + params, committeeMembersPage)

  function move(cursor?: string) {
    setAfter(cursor)
    refresh()
  }

  return <div className="mt-4">
    <div className="agenda-heading">
      <h5 className="font-semibold">{division ? 'Panitia · ' + division.name : 'Panitia aktif'}</h5>
      <div className="agenda-actions">
        {division && <button type="button" onClick={clearDivision}>Seluruh cakupan</button>}
        <button type="button" disabled={loading} onClick={() => move()}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Perbarui panitia</span></button>
      </div>
    </div>
    {loading && <p role="status">Memuat panitia…</p>}
    {error && <p role="alert">{error}</p>}
    {!loading && page && <>
      {page.entries.length > 0 ? <ul className="agenda-list native-ops-list">
        {page.entries.map((member) => <li key={member.mandateId} className="agenda-item">
          <div>
            <p className="font-semibold">{member.email}</p>
            <p>{roleNames[member.role]} · {member.divisionName ?? 'Tingkat event'}</p>
            <p>Akhir mandat <time dateTime={member.expiresAt}>{dateTime.format(new Date(member.expiresAt))}</time></p>
          </div>
        </li>)}
      </ul> : <p>Belum ada panitia aktif pada cakupan ini.</p>}
      <div className="agenda-actions">
        {after && <button type="button" onClick={() => move()}>Panitia halaman awal</button>}
        {page.next && <button type="button" onClick={() => move(page.next!)}>Panitia berikutnya</button>}
      </div>
    </>}
  </div>
}
