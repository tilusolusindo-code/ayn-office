import {useState} from 'react'
import {versionedGisAggregateIndex,versionedGisAggregateLayer,versionedGisAggregateResponse} from '../../../packages/contracts/src/versioned-gis-fixture'
import {useOfficePage} from './office-page'

const layers={
  registered_electors:'DPT sintetis',polling_places:'TPS sintetis',population:'Penduduk sintetis',
} as const
type Layer=keyof typeof layers
type Release=ReturnType<typeof versionedGisAggregateIndex.parse>['releases'][number]
const formatter=new Intl.NumberFormat('id-ID')
const periodLabel=({from,toExclusive}:Release['period'])=>from+' sampai sebelum '+toExclusive+' WIB'

export default function GisScreenedAggregates({base}:{base:string}) {
  const [layer,setLayer]=useState<Layer>('registered_electors')
  return <section className="gis-replay-controls gis-screened-release" aria-label="Lapisan agregat sintetis">
    <h3>Lapisan agregat sintetis</h3>
    <p>Bukan data resmi atau ukuran dukungan politik. Angka ini terpisah dari hitungan kegiatan dan tidak mengubah peta aktivitas.</p>
    <label>Lapisan statistik <select value={layer} onChange={e=>setLayer(versionedGisAggregateLayer.parse(e.target.value))}>
      {Object.entries(layers).map(([id,name])=><option key={id} value={id}>{name}</option>)}
    </select></label>
    <ReleaseIndex key={layer} endpoint={base+'/area-aggregates/'+layer} layer={layer}/>
  </section>
}

function ReleaseIndex({endpoint,layer}:{endpoint:string;layer:Layer}) {
  const [id,setId]=useState('')
  const [boundary,setBoundary]=useState('')
  const {page,loading,error,refresh}=useOfficePage(endpoint,versionedGisAggregateIndex)
  if(loading)return <p role="status">Memuat daftar rilis sintetis…</p>
  if(error||page?.layer!==layer)return <div role="alert"><p>{error||'Lapisan tidak sesuai dengan pilihan aktif.'}</p>
    <button type="button" onClick={refresh}>Muat ulang daftar rilis</button></div>
  if(!page.releases.length)return <p role="status">Belum ada rilis untuk lapisan ini.</p>
  const boundaryKey=(item:Release)=>item.boundary.datasetId+'/'+item.boundary.versionId
  const versions=[...new Set(page.releases.map(boundaryKey))]
  const choices=page.releases.filter(item=>!boundary||boundaryKey(item)===boundary)
  const selected=choices.find(item=>item.releaseId===id)
  return <>
    <label>Versi batas <select value={boundary} onChange={e=>{setBoundary(e.target.value);setId('')}}>
      <option value="">Semua versi pada daftar</option>
      {versions.map(version=><option key={version}>{version}</option>)}
    </select></label>
    <label>Periode dan rilis <select value={selected?.releaseId??''} onChange={e=>setId(e.target.value)}>
      <option value="">Pilih periode dan rilis</option>
      {choices.map(item=><option key={item.releaseId} value={item.releaseId}>{periodLabel(item.period)} · {item.releaseId}</option>)}
    </select></label>
    {page.more&&<p>Daftar dibatasi 16 rilis per lapisan; bukan inventaris lengkap.</p>}
    {selected&&<ReleaseCells key={selected.releaseId} endpoint={endpoint+'/'+encodeURIComponent(selected.releaseId)} selected={selected}/>}
  </>
}

function ReleaseCells({endpoint,selected}:{endpoint:string;selected:Release}) {
  const [area,setArea]=useState('')
  const {page,loading,error,refresh}=useOfficePage(endpoint,versionedGisAggregateResponse)
  if(loading)return <p role="status">Memuat rilis sintetis…</p>
  if(error||!page||page.layer!==selected.layer||page.releaseId!==selected.releaseId||
    page.boundary.datasetId!==selected.boundary.datasetId||page.boundary.versionId!==selected.boundary.versionId||
    page.boundary.checksumSha256!==selected.boundary.checksumSha256||
    page.period.from!==selected.period.from||page.period.toExclusive!==selected.period.toExclusive||
    page.source.dataset!==selected.source.dataset||page.source.edition!==selected.source.edition||
    page.source.publishedOn!==selected.source.publishedOn||page.source.attribution!==selected.source.attribution||
    page.coverage!==selected.coverage)return <div role="alert"><p>{error||'Metadata rilis tidak sesuai daftar.'}</p>
      <button type="button" onClick={refresh}>Muat ulang rilis</button></div>
  const unit=page.unit==='places'?'lokasi TPS':'orang'
  return <>
    <p>{periodLabel(page.period)} · {page.coverage==='partial'?'Cakupan sebagian wilayah':'Semua wilayah versi batas terwakili'}.</p>
    <p>Sumber {page.source.dataset} · edisi {page.source.edition} · terbit {page.source.publishedOn} · atribusi {page.source.attribution}.</p>
    <p>Batas {page.boundary.datasetId} / {page.boundary.versionId}</p>
    <details className="gis-replay-provenance"><summary>Checksum batas</summary><code>{page.boundary.checksumSha256}</code></details>
    <label>Wilayah pada rilis <select value={area} onChange={e=>setArea(e.target.value)}>
      <option value="">Semua wilayah pada rilis</option>
      {page.cells.map(cell=><option key={cell.areaId}>{cell.areaId}</option>)}
    </select></label>
    <p>Angka kecil tidak ditampilkan menurut aturan simulasi. Nilai yang tidak tersedia bukan nol.</p>
    <table className="gis-coverage">
      <caption>{layers[page.layer]} per wilayah</caption>
      <thead><tr><th scope="col">Wilayah</th><th scope="col">Jumlah ({unit})</th></tr></thead>
      <tbody>{page.cells.filter(cell=>!area||cell.areaId===area).map(cell=><tr key={cell.areaId}>
        <th scope="row">{cell.areaId}</th><td>{cell.state==='provided'?formatter.format(cell.count):cell.state==='suppressed'?'Tidak ditampilkan':'Tidak tersedia'}</td>
      </tr>)}</tbody>
    </table>
  </>
}
