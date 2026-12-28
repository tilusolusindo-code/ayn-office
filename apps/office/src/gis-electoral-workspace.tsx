import { useMemo, useState } from 'react'
import { gisFoundationLayers } from './gis-map-foundation'
import type { ElectoralAdminLevel, ElectoralDapilType } from './gis-electoral-analysis'

type Indicator = 'participation' | 'population' | 'valid_votes' | 'party_votes' | 'candidate_votes' | 'tps' | 'pora' | 'agenda' | 'canvassing'

const indicators: { value: Indicator; label: string; source: string }[] = [
  { value: 'participation', label: 'Partisipasi pemilih', source: 'KPU · data pemilih dan pengguna hak pilih' },
  { value: 'population', label: 'Jumlah / kepadatan penduduk', source: 'BPS · statistik penduduk' },
  { value: 'valid_votes', label: 'Suara sah', source: 'KPU · rekapitulasi hasil' },
  { value: 'party_votes', label: 'Perolehan suara partai', source: 'KPU · rekapitulasi hasil' },
  { value: 'candidate_votes', label: 'Perolehan suara kandidat', source: 'KPU · rekapitulasi hasil' },
  { value: 'tps', label: 'Sebaran TPS', source: 'KPU · lokasi dan identitas TPS' },
  { value: 'pora', label: 'Sebaran PORA', source: 'Data operasional AYN' },
  { value: 'agenda', label: 'Sebaran kegiatan', source: 'Data agenda AYN' },
  { value: 'canvassing', label: 'Cakupan canvassing', source: 'Data operasional AYN' },
]

const levels: { value: ElectoralAdminLevel; label: string }[] = [
  { value: 'national', label: 'Nasional' },
  { value: 'province', label: 'Provinsi' },
  { value: 'regency_city', label: 'Kabupaten / Kota' },
  { value: 'district', label: 'Kecamatan' },
  { value: 'village', label: 'Kelurahan / Desa' },
  { value: 'rw', label: 'RW' },
  { value: 'rt', label: 'RT' },
]

const dapilTypes: { value: ElectoralDapilType; label: string }[] = [
  { value: 'DPR_RI', label: 'DPR RI' },
  { value: 'DPRD_PROVINCE', label: 'DPRD Provinsi' },
  { value: 'DPRD_REGENCY_CITY', label: 'DPRD Kabupaten / Kota' },
]

export default function GisElectoralWorkspace() {
  const [indicator, setIndicator] = useState<Indicator>('participation')
  const [year, setYear] = useState('2024')
  const [level, setLevel] = useState<ElectoralAdminLevel>('province')
  const [dapilType, setDapilType] = useState<ElectoralDapilType>('DPR_RI')
  const [showDapil, setShowDapil] = useState(true)
  const [showTps, setShowTps] = useState(false)
  const selected = useMemo(() => indicators.find(item => item.value === indicator)!, [indicator])
  const requiredLayer = indicator === 'population' ? 'population'
    : indicator === 'tps' ? 'tps'
    : indicator === 'pora' ? 'pora'
    : indicator === 'agenda' ? 'agenda'
    : indicator === 'canvassing' ? 'canvassing'
    : 'tps'
  const layer = gisFoundationLayers.find(item => item.key === requiredLayer)
  const unavailable = layer?.state !== 'connected'
  const rtNotice = level === 'rt' && ['participation', 'valid_votes', 'party_votes', 'candidate_votes'].includes(indicator)

  return <section className="gis-electoral-workspace" aria-labelledby="gis-electoral-title">
    <header className="gis-electoral-header">
      <div>
        <p className="desk-label">GIS V3 · Electoral Intelligence</p>
        <h3 id="gis-electoral-title">Analisis elektoral dan tematik</h3>
        <p>Pilih indikator, periode, dan tingkat wilayah. Overlay hanya dapat digambar setelah dataset serta geometri yang sesuai lolos verifikasi.</p>
      </div>
      <span className="gis-data-state" data-state="pending">Sumber belum terhubung</span>
    </header>

    <div className="gis-electoral-controls">
      <label>Indikator peta
        <select value={indicator} onChange={event => setIndicator(event.target.value as Indicator)}>
          {indicators.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </label>
      <label>Tahun / edisi
        <select value={year} onChange={event => setYear(event.target.value)}>
          <option value="2024">Pemilu 2024</option>
          <option value="2019">Pemilu 2019</option>
          <option value="2014">Pemilu 2014</option>
        </select>
      </label>
      <label>Tingkat wilayah
        <select value={level} onChange={event => setLevel(event.target.value as ElectoralAdminLevel)}>
          {levels.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </label>
      <label>Jenis Dapil
        <select value={dapilType} onChange={event => setDapilType(event.target.value as ElectoralDapilType)}>
          {dapilTypes.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </label>
    </div>

    <div className="gis-electoral-layer-toggles">
      <label><input type="checkbox" checked={showDapil} onChange={event => setShowDapil(event.target.checked)}/> Batas Dapil</label>
      <label><input type="checkbox" checked={showTps} onChange={event => setShowTps(event.target.checked)}/> Titik TPS</label>
    </div>

    <div className="gis-electoral-readiness" role="status">
      <strong>{selected.label}</strong>
      <span>{selected.source}</span>
      <p>{unavailable
        ? 'Layer sumber belum memiliki dataset resmi terverifikasi yang terhubung ke peta. Sistem tidak akan menampilkan angka atau warna buatan.'
        : 'Layer sumber tersedia; pemeriksaan versi, cakupan, dan geometri tetap diperlukan sebelum ditampilkan.'}</p>
      {rtNotice && <p>Hasil suara resmi tidak diagregasikan ke RT. Pada tingkat ini tampilkan data administratif / demografi yang benar-benar tersedia.</p>}
      <small>Konfigurasi: {year} · {levels.find(item => item.value === level)?.label} · {showDapil ? dapilTypes.find(item => item.value === dapilType)?.label + ' aktif' : 'Dapil disembunyikan'} · {showTps ? 'TPS aktif' : 'TPS disembunyikan'}</small>
    </div>
  </section>
}
