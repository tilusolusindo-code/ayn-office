import './desk-operations.css'
import { poraEventsPage, poraPath } from '@ayn/contracts'
import { useState } from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'
import { useOfficePage } from './office-page'
import PoraMap from './pora-map'
import './gis-polish.css'

export default function GisPanel({ mandates }: { mandates: AccessMandate[] }) {
  const options = mandates.filter(m => ['owner', 'assistant', 'event_lead', 'division_lead', 'member'].includes(m.role))
  const [selection, setSelection] = useState('')
  const selected = options.find(m => m.id === selection) ?? options[0]
  return <div className="gis-workspace gis-desk">
    {options.length > 1 && <label className="gis-scope">Mandat peta
      <select value={selected?.id ?? ''} onChange={event => setSelection(event.target.value)}>
        {options.map(m => <option key={m.id} value={m.id}>{mandateLabel(m)}</option>)}
      </select>
    </label>}
    {selected ? <GisEvents key={selected.id} mandate={selected.id} /> :
      <p className="gis-state">Tidak ada mandat yang dapat membuka peta wilayah.</p>}
  </div>
}

function GisEvents({ mandate }: { mandate: string }) {
  const [after, setAfter] = useState<string>()
  const endpoint = poraPath(mandate) + '/events' + (after ? '?after=' + encodeURIComponent(after) : '')
  const { page, loading, error, refresh } = useOfficePage(endpoint, poraEventsPage)
  if (loading) return <p className="gis-state" role="status">Memuat lokasi kegiatan untuk mandat ini…</p>
  if (error || !page) return <div className="gis-state" role="alert">
    <p><strong>Lokasi kegiatan belum dapat dimuat.</strong><br />{error || 'Periksa akses mandat atau coba lagi.'}</p>
    <button type="button" onClick={refresh}>Coba lagi</button>
  </div>
  const linked = page.entries.filter(event => event.locationId)
  return <>
    <PoraMap events={page.entries} native />
    <p className="gis-map-status">{linked.length
      ? `${linked.length} dari ${page.entries.length} kegiatan di halaman ini memiliki lokasi katalog.`
      : 'Belum ada kegiatan berlokasi di halaman ini. Titik katalog tetap bisa dibuka.'}</p>
    {(page.next || after) && <div className="gis-paging">
      {after && <button type="button" onClick={() => setAfter(undefined)}>Kembali ke awal</button>}
      {page.next && <button type="button" onClick={() => setAfter(page.next ?? undefined)}>Kegiatan berikutnya</button>}
    </div>}
  </>
}
