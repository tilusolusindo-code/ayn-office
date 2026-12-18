import { committeeDivisionsPage, committeeMembersPage } from '@ayn/contracts'
import { useState } from 'react'
import { roleNames } from './access-labels'
import { usePoraPage } from './pora-page'

const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export function PoraCommittee({ endpoint }: { endpoint: string }) {
  const [after, setAfter] = useState<string>()
  const [division, setDivision] = useState<{ id: string; name: string }>()
  const query = after ? '?' + new URLSearchParams({ after }) : ''
  const { page, loading, error, refresh } = usePoraPage(endpoint + '/divisions' + query, committeeDivisionsPage)

  function move(cursor?: string) {
    setAfter(cursor)
    refresh()
  }

  return (
    <section className="mandate-panel" aria-label="Struktur kepanitiaan">
      <div className="agenda-heading">
        <h5 className="font-semibold">Divisi kepanitiaan</h5>
        <button type="button" disabled={loading} onClick={() => move()}>Perbarui divisi</button>
      </div>
      {loading && <p role="status">Memuat divisi…</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && page && <>
        {page.entries.length > 0 ? (
          <div className="agenda-actions" role="group" aria-label="Filter divisi">
            {page.entries.map((item) => (
              <button type="button" key={item.id} aria-pressed={division?.id === item.id}
                onClick={() => setDivision(division?.id === item.id ? undefined : item)}>{item.name}</button>
            ))}
          </div>
        ) : <p>Belum ada divisi pada cakupan ini.</p>}
        <div className="agenda-actions">
          {after && <button type="button" onClick={() => move()}>Divisi halaman awal</button>}
          {page.next && <button type="button" onClick={() => move(page.next!)}>Divisi berikutnya</button>}
        </div>
      </>}
      <CommitteeMembers key={division ? 'division:' + division.id : 'all'} endpoint={endpoint} division={division} clearDivision={() => setDivision(undefined)} />
    </section>
  )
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
  const { page, loading, error, refresh } = usePoraPage(endpoint + '/members?' + params, committeeMembersPage)

  function move(cursor?: string) {
    setAfter(cursor)
    refresh()
  }

  return <div className="mt-4">
    <div className="agenda-heading">
      <h5 className="font-semibold">{division ? 'Panitia · ' + division.name : 'Panitia aktif'}</h5>
      <div className="agenda-actions">
        {division && <button type="button" onClick={clearDivision}>Seluruh cakupan</button>}
        <button type="button" disabled={loading} onClick={() => move()}>Perbarui panitia</button>
      </div>
    </div>
    {loading && <p role="status">Memuat panitia…</p>}
    {error && <p role="alert">{error}</p>}
    {!loading && page && <>
      {page.entries.length > 0 ? <ul className="agenda-list">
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
