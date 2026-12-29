import { useState } from 'react'
import { gisSourceCatalog, gisSourceStatusLabel } from './gis-source-catalog'
import './gis-source-catalog.css'

export default function GisElectoralWorkspace() {
  const [sourceFilter,setSourceFilter]=useState<'all'|'national'|'jakarta'>('all')
  const rows=gisSourceCatalog.filter(source=>sourceFilter==='all'||(sourceFilter==='national'?source.coverage==='Nasional':source.coverage!=='Nasional'))
  return <section className="gis-electoral-workspace" aria-labelledby="gis-electoral-title">
    <header className="gis-electoral-header"><div>
      <p className="desk-label">GIS V3 · Data Registry</p>
      <h3 id="gis-electoral-title">Sumber data wilayah dan elektoral</h3>
      <p>Katalog sumber resmi yang ditemukan. Setiap layer baru dapat diaktifkan setelah data diunduh, diaudit, dan dicatat sebagai versi terverifikasi.</p>
    </div><span className="gis-data-state">{gisSourceCatalog.length} sumber ditemukan</span></header>
    <div className="gis-source-toolbar" role="group" aria-label="Filter cakupan sumber">
      <button type="button" aria-pressed={sourceFilter==='all'} onClick={()=>setSourceFilter('all')}>Semua</button>
      <button type="button" aria-pressed={sourceFilter==='national'} onClick={()=>setSourceFilter('national')}>Nasional</button>
      <button type="button" aria-pressed={sourceFilter==='jakarta'} onClick={()=>setSourceFilter('jakarta')}>DKI Jakarta</button>
    </div>
    <div className="gis-source-list">{rows.map(source=><article className="gis-source-card" key={source.id}>
      <div className="gis-source-card-heading"><div><h4>{source.title}</h4><p>{source.publisher} · {source.coverage}</p></div>
        <span data-status={source.status}>{gisSourceStatusLabel(source.status)}</span></div>
      <dl><div><dt>Detail wilayah</dt><dd>{source.granularity}</dd></div><div><dt>Periode / edisi</dt><dd>{source.dataPeriod}</dd></div><div><dt>Format</dt><dd>{source.format}</dd></div></dl>
      <p className="gis-source-notes">{source.notes}</p>
      <a href={source.url} target="_blank" rel="noreferrer">Buka layanan sumber ↗</a>
    </article>)}</div>
    <p className="gis-source-disclaimer">Status katalog bukan berarti data telah masuk ke peta. Tidak ada angka, poligon, atau batas RT/RW yang direkayasa.</p>
  </section>
}
