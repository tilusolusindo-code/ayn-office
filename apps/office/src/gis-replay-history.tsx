import {useState} from 'react'
import {versionedGisFixtureIndex,versionedGisReplayResponse} from '../../../packages/contracts/src/versioned-gis-fixture'
import {useOfficePage} from './office-page'

type Listed=ReturnType<typeof versionedGisFixtureIndex.parse>['replays'][number]
type Replay=ReturnType<typeof versionedGisReplayResponse.parse>['payload']
const wib=new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'medium',timeStyle:'medium'})
const instant=(value:string)=>wib.format(new Date(value))+' WIB'
const periodLabel=({from,toExclusive}:Listed['period'])=>from+' sampai sebelum '+toExclusive+' WIB'
const notes=(
  <p>Hasil yang sudah disimpan operator lokal. Membuka histori tidak menghitung ulang atau mengubah kegiatan sumber. Ini bukan batas resmi atau ukuran dukungan politik.</p>
)

export default function GisReplayHistory({base}:{base:string}) {
  const [id,setId]=useState('')
  const {page,loading,error,refresh}=useOfficePage(base,versionedGisFixtureIndex)
  const selected=page?.replays.find(item=>item.requestId===id)
  return <section aria-label="Histori penghitungan sintetis" className="gis-replay-controls gis-screened-release">
    <h3>Histori penghitungan sintetis</h3>
    {notes}
    {loading?<p role="status">Memuat histori penghitungan…</p>:error?
      <div role="alert"><p>{error}</p><button type="button" onClick={refresh}>Muat ulang histori</button></div>:
      !page?.replays.length?<p role="status">Belum ada hasil penghitungan yang tersimpan.</p>:<>
        <label>Periode dan waktu penghitungan <select value={selected?.requestId??''} onChange={e=>setId(e.target.value)}>
          <option value="">Pilih hasil yang tersimpan</option>
          {page.replays.map(item=><option key={item.requestId} value={item.requestId}>
            {periodLabel(item.period)} · dihitung {instant(item.processedAt)} · {item.requestId.slice(0,12)}
          </option>)}
        </select></label>
        {page.moreReplays&&<p>Hanya 16 hasil terakhir; ini bukan seluruh histori.</p>}
        {selected&&<ReplayDetails key={selected.requestId} base={base} selected={selected}/>}
      </>}
  </section>
}

function ReplayDetails({base,selected}:{base:string;selected:Listed}) {
  const {page,loading,error,refresh}=useOfficePage(base+'/replays/'+encodeURIComponent(selected.requestId),versionedGisReplayResponse)
  if(loading)return <p role="status">Memuat hasil penghitungan tersimpan…</p>
  if(error||!page||page.requestId!==selected.requestId||page.processedAt!==selected.processedAt||
    page.payload.period.from!==selected.period.from||page.payload.period.toExclusive!==selected.period.toExclusive)
    return <div role="alert"><p>{error||'Hasil tidak sesuai dengan histori yang dipilih.'}</p>
      <button type="button" onClick={refresh}>Muat ulang hasil</button></div>
  const {payload}=page
  const delta=(ids:readonly string[])=>ids.length?ids.join(', '):'Tidak ada'
  return <article aria-label="Hasil penghitungan tersimpan">
    <h4>{periodLabel(payload.period)}</h4>
    <p>Dihitung {instant(page.processedAt)}. Data diterima sampai {instant(payload.factsCutoff)}.</p>
    <p>Sumber {payload.source.datasetId} / {payload.source.datasetVersion} · definisi {payload.definition}.</p>
    <p>{payload.changed.movedBetweenAreas} pindah wilayah · {payload.changed.gainedArea} mendapat padanan · {payload.changed.lostArea} kehilangan padanan · {payload.changed.unmappedReasonChanged} berubah alasan tak terpetakan.</p>
    <p>Wilayah ditambah: {delta(payload.addedAreaIds)}. Wilayah dihapus: {delta(payload.removedAreaIds)}.</p>
    <ReplayProjection label="Sebelum" data={payload.before} provenance={payload.provenance.before}/>
    <ReplayProjection label="Sesudah" data={payload.after} provenance={payload.provenance.after}/>
  </article>
}

function ReplayProjection({label,data,provenance}:{label:string;data:Replay['before'];provenance:Replay['provenance']['before']}) {
  const {boundary,total,mapped,unmatched}=data
  return <section aria-label={label+' perubahan batas'}>
    <h5>{label} · {boundary.datasetId} / {boundary.boundaryVersion}</h5>
    <p>{mapped} dari {total} kegiatan terpetakan; {total-mapped} tak terpetakan.</p>
    <p>Tanpa lokasi {unmatched.missing} · di luar {unmatched.outside} · di garis batas {unmatched.edge} · tumpang tindih {unmatched.overlap}.</p>
    <table className="gis-coverage">
      <caption>{label}: kegiatan tercatat per wilayah</caption>
      <thead><tr><th scope="col">Wilayah</th><th scope="col">PORA</th><th scope="col">Agenda</th><th scope="col">Kampanye</th></tr></thead>
      <tbody>{data.byArea.map(({areaId,counts})=><tr key={areaId}><th scope="row">{areaId}</th>
        <td>{counts.pora}</td><td>{counts.office_agenda}</td><td>{counts.campaign}</td>
      </tr>)}</tbody>
    </table>
    <details className="gis-replay-provenance"><summary>Rilis dan checksum {label.toLowerCase()}</summary>
      <p>Rilis {provenance.release.releaseId} · {provenance.release.releasedOn} · atribusi {provenance.release.attribution}.</p>
      <code>{provenance.checksumSha256}</code>
    </details>
  </section>
}
