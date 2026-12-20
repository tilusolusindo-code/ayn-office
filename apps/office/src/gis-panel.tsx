import './desk-operations.css'
import { poraEventsPage, poraPath } from '@ayn/contracts'
import { useState } from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'
import { OfficeIcon } from './office-icon'
import { useOfficePage } from './office-page'
import PoraMap from './pora-map'
import './gis-polish.css'

export default function GisPanel({ mandates }: { mandates: AccessMandate[] }) {
  const options = mandates.filter(m => ['owner', 'assistant', 'event_lead', 'division_lead', 'member'].includes(m.role))
  const [selection, setSelection] = useState('')
  const selected = options.find(m => m.id === selection) ?? options[0]
  return <div className="gis-workspace gis-desk">
    <div className="gis-overview">
      <div className="gis-context">
        <OfficeIcon name="pin" />
        <div>
          <h3>Lokasi kegiatan</h3>
          <p>Lihat sebaran kegiatan PORA yang dapat diakses oleh mandat Anda. Wilayah dan titik lokasi berasal dari katalog sintetis.</p>
        </div>
      </div>
      {options.length > 1 && <label className="gis-scope">Mandat peta
        <select value={selected?.id ?? ''} onChange={event => setSelection(event.target.value)}>
          {options.map(m => <option key={m.id} value={m.id}>{mandateLabel(m)}</option>)}
        </select>
      </label>}
    </div>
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
  const locations = new Set(linked.map(event => event.locationId))
  return <>
    <PoraMap events={page.entries} native />
    <dl className="gis-stats ops-strip" aria-label="Ringkasan lokasi pada halaman ini">
      <div><dt>Kegiatan dimuat</dt><dd>{page.entries.length}</dd></div>
      <div><dt>Dengan lokasi</dt><dd>{linked.length}</dd></div>
      <div><dt>Titik kegiatan</dt><dd>{locations.size}</dd></div>
    </dl>
    {!linked.length && <p className="gis-state">{page.entries.length
      ? 'Kegiatan pada halaman ini belum memiliki lokasi katalog. Titik katalog tetap dapat dijelajahi.'
      : 'Belum ada kegiatan pada halaman ini. Titik katalog tetap dapat dijelajahi.'}</p>}
    <div className="gis-legend" aria-label="Legenda peta">
      <span><i aria-hidden="true" /> Batas wilayah</span>
      <span><i aria-hidden="true" /> Titik katalog</span>
    </div>
    {(page.next || after) && <div className="gis-paging">
      {after && <button type="button" onClick={() => setAfter(undefined)}>Kembali ke awal</button>}
      {page.next && <button type="button" onClick={() => setAfter(page.next ?? undefined)}>Kegiatan berikutnya</button>}
    </div>}
  </>
}
