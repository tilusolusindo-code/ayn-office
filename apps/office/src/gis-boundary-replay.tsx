import {poraRegions} from '@ayn/contracts'
import {useState} from 'react'
import {compareGeographicActivityFixtures} from '../../../packages/contracts/src/geographic-history'
import {DeskSection} from './desk-system'

const source={synthetic:true,workspaceId:'ayn-boundary-fixture',datasetId:'kegiatan-sintetis',datasetVersion:'1'}
const boundary={synthetic:true,workspaceId:source.workspaceId,datasetId:'batas-sintetis',crs:'EPSG:4326'}
const north={id:'utara',rectangles:[poraRegions.north.bounds]}
const south={id:'selatan',rectangles:[poraRegions.south.bounds]}
const versions=[
  {...boundary,boundaryVersion:'v1',status:'temporary',validFrom:'2026-01-01',validUntil:'2028-01-01',areas:[north,south]},
  {...boundary,boundaryVersion:'v2',status:'official_fixture',validFrom:'2028-01-01',validUntil:null,areas:[
    {id:'utara',rectangles:[[[107.50,-6.92],[107.54,-6.87]]]},
    {id:'timur',rectangles:[[[107.54,-6.92],[107.58,-6.87]]]},south,
  ]},
] as const

const batch={...source,activities:[
  {id:'pindah',source:'pora',occurredAt:'2025-12-31T17:00:00Z',location:{kind:'recorded',coordinates:[107.56,-6.90],administrativeCode:'sim-01'}},
  {id:'tepi',source:'office_agenda',occurredAt:'2026-06-01T09:00:00+07:00',location:{kind:'recorded',coordinates:[107.54,-6.90],administrativeCode:'sim-01'}},
  {id:'tanpa-titik',source:'pora',occurredAt:'2026-06-01T09:00:00+07:00',location:{kind:'missing',reason:'not_recorded'}},
  {id:'luar',source:'pora',occurredAt:'2026-12-31T17:00:00Z',location:{kind:'recorded',coordinates:[106.99,-6.90],administrativeCode:'sim-02'}},
]}
const areas={utara:'Utara',selatan:'Selatan',timur:'Timur'}
type Projection=ReturnType<typeof compareGeographicActivityFixtures>['before']

function VersionSummary({projection}:{projection:Projection}) {
  const {boundary,unmatched}=projection
  return <div>
    <h3>{boundary.boundaryVersion.toUpperCase()} · {boundary.status==='temporary'?'Sementara':'Simulasi versi resmi'}</h3>
    <p className="desk-page-description">{boundary.datasetId} · {boundary.crs} · Berlaku dari {boundary.validFrom}{boundary.validUntil?' hingga sebelum '+boundary.validUntil:''}</p>
    <p>{projection.mapped} dari {projection.total} kegiatan terpetakan</p>
    <p className="desk-page-description">Tanpa lokasi {unmatched.missing} · Di luar batas {unmatched.outside} · Di garis batas {unmatched.edge} · Tumpang tindih {unmatched.overlap}</p>
  </div>
}

export default function GisBoundaryReplay() {
  const [year,setYear]=useState(2026)
  const [reversed,setReversed]=useState(false)
  const {before,after,addedAreaIds,removedAreaIds,changed,source}=compareGeographicActivityFixtures({
    batch,before:versions[reversed?1:0],after:versions[reversed?0:1],
    period:{from:year+'-01-01',toExclusive:(year+1)+'-01-01'},
  })
  const names=(ids:readonly string[])=>ids.map(id=>areas[id as keyof typeof areas]??id).join(', ')||'—'
  return <DeskSection title="Perbandingan versi batas sintetis" kicker="Latihan lokal">
    <p className="desk-page-description">Sumber {source.datasetId} versi {source.datasetVersion}. Dua versi batas diterapkan pada fakta yang sama dari tahun terpilih (WIB). Versi simulasi tidak berlaku sebagai batas resmi.</p>
    <div className="gis-paging gis-replay-controls">
      <label>Tahun simulasi <select value={year} onChange={event=>setYear(Number(event.target.value))}>
        <option value={2026}>2026</option><option value={2027}>2027</option>
      </select></label>
      <button type="button" onClick={()=>setReversed(value=>!value)}>Tukar urutan versi</button>
    </div>
    <p role="status">{year} WIB · {before.boundary.boundaryVersion.toUpperCase()} → {after.boundary.boundaryVersion.toUpperCase()} · {changed.movedBetweenAreas} pindah wilayah, {changed.lostArea} kehilangan padanan, {changed.gainedArea} mendapat padanan</p>
    <div className="gis-replay-results">
      <VersionSummary projection={before}/>
      <VersionSummary projection={after}/>
    </div>
    <p>Wilayah ditambah · {names(addedAreaIds)}</p>
    <p>Wilayah dihapus · {names(removedAreaIds)}</p>
  </DeskSection>
}
