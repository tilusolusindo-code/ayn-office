import {poraRegions} from '@ayn/contracts'
import {lazy,Suspense,useEffect,useState} from 'react'
import {replayVerifiedGeographicBoundaryFixtures} from '../../../packages/contracts/src/geographic-boundary-provenance'
import {DeskSection,DeskState} from './desk-system'
import {formatWib} from './wib-display'

const GisActivityCoverage=import.meta.env.DEV&&import.meta.env.VITE_AYN_V3_FIXTURES==='true'?lazy(()=>import('./gis-activity-coverage')):null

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
  {...boundary,boundaryVersion:'v3',status:'temporary',validFrom:'2030-01-01',validUntil:null,areas:[
    north,{id:'selatan',rectangles:[[[107.50,-6.96],[107.58,-6.92]]]},
  ]},
] as const
const checksums=[
  'bf81c0513f48498cc95e0ba4977110b8cec1a752f0fd56747ae5a8f4f4054dae',
  '93eecaf35c92423f29a8baff9753c8d55146c8936410816e1295d8abbf508ab2',
  '037874f73232923ad0c2406c578d979b6386320e80c2d46bb729e4a11380f9e5',
] as const
const packages=versions.map((boundary,index)=>({
  boundary,checksumSha256:checksums[index],
  release:{origin:'synthetic_fixture',releaseId:'simulasi-'+boundary.boundaryVersion,
    releasedOn:boundary.validFrom,attribution:'Fixture internal AYN Office',usage:'fixture_only'},
}))

const batch={...source,activities:[
  {id:'pindah',source:'pora',occurredAt:'2025-12-31T17:00:00Z',location:{kind:'recorded',coordinates:[107.56,-6.90],administrativeCode:'sim-01'}},
  {id:'tepi',source:'office_agenda',occurredAt:'2026-06-01T09:00:00+07:00',location:{kind:'recorded',coordinates:[107.54,-6.90],administrativeCode:'sim-01'}},
  {id:'tanpa-titik',source:'pora',occurredAt:'2026-06-01T09:00:00+07:00',location:{kind:'missing',reason:'not_recorded'}},
  {id:'luar',source:'pora',occurredAt:'2026-12-31T17:00:00Z',location:{kind:'recorded',coordinates:[106.99,-6.90],administrativeCode:'sim-02'}},
]}
const areas={utara:'Utara',selatan:'Selatan',timur:'Timur'}
type Result=Awaited<ReturnType<typeof replayVerifiedGeographicBoundaryFixtures>>
type Projection=Result['replay']['before']

function VersionSummary({projection,provenance}:{projection:Projection;provenance:Result['provenance']['before']}) {
  const {boundary,unmatched}=projection
  return <div>
    <h3>{boundary.boundaryVersion.toUpperCase()} · {boundary.status==='temporary'?'Sementara':'Simulasi versi resmi'}</h3>
    <p className="desk-page-description">{boundary.datasetId} · {boundary.crs} · Berlaku dari {boundary.validFrom}{boundary.validUntil?' hingga sebelum '+boundary.validUntil:''}</p>
    <p>{projection.mapped} dari {projection.total} kegiatan terpetakan</p>
    <p className="desk-page-description">Tanpa lokasi {unmatched.missing} · Di luar batas {unmatched.outside} · Di garis batas {unmatched.edge} · Tumpang tindih {unmatched.overlap}</p>
    <details className="gis-replay-provenance">
      <summary>Rilis dan checksum {boundary.boundaryVersion.toUpperCase()}</summary>
      <p>{provenance.release.releaseId} · {provenance.release.releasedOn} · {provenance.release.attribution}</p>
      <p>SHA-256 <code>{provenance.checksumSha256}</code></p>
    </details>
  </div>
}

export default function GisBoundaryReplay({fixtureWorkspace=false}:{fixtureWorkspace?:boolean}) {
  const [year,setYear]=useState(2026)
  const [[before,after],setPair]=useState<readonly [number,number]>([0,1])
  const [coverageOpen,setCoverageOpen]=useState(false)
  return <DeskSection title="Perbandingan versi batas sintetis" kicker="Latihan lokal">
    <p className="desk-page-description">Sumber {source.datasetId} versi {source.datasetVersion}. Dua versi batas diterapkan pada fakta yang sama dari tahun terpilih (WIB). Versi simulasi tidak berlaku sebagai batas resmi.</p>
    <div className="gis-paging gis-replay-controls">
      <label>Versi sebelum <select value={before} onChange={event=>setPair([Number(event.target.value),after])}>
        {versions.map((item,index)=><option key={item.boundaryVersion} value={index} disabled={index===after}>
          {item.boundaryVersion.toUpperCase()}{index===2?' · Simulasi gabung':''}
        </option>)}
      </select></label>
      <label>Versi sesudah <select value={after} onChange={event=>setPair([before,Number(event.target.value)])}>
        {versions.map((item,index)=><option key={item.boundaryVersion} value={index} disabled={index===before}>
          {item.boundaryVersion.toUpperCase()}{index===2?' · Simulasi gabung':''}
        </option>)}
      </select></label>
      <label>Tahun simulasi <select value={year} onChange={event=>setYear(Number(event.target.value))}>
        <option value={2026}>2026</option><option value={2027}>2027</option>
      </select></label>
      <button type="button" onClick={()=>setPair([after,before])}>Tukar urutan versi</button>
    </div>
    <VerifiedReplay key={year+'-'+before+'-'+after} year={year} pair={[before,after]}/>
    {GisActivityCoverage&&fixtureWorkspace&&<details open={coverageOpen} onToggle={event=>setCoverageOpen(event.currentTarget.open)}>
      <summary>Cakupan aktivitas pada wilayah rencana</summary>
      {coverageOpen&&<Suspense fallback={<DeskState kind="loading" title="Memuat cakupan rencana…"/>}>
        <section aria-label="Cakupan aktivitas sintetis">
          <GisActivityCoverage key={year+'-'+before+'-'+after} year={year} before={packages[before]!} after={packages[after]!}/>
        </section>
      </Suspense>}
    </details>}
  </DeskSection>
}

function VerifiedReplay({year,pair:[beforeIndex,afterIndex]}:{year:number;pair:readonly [number,number]}) {
  const [result,setResult]=useState<{data:Result;processedAt:Date}|null>()
  useEffect(()=>{
    let active=true
    void replayVerifiedGeographicBoundaryFixtures({
      batch,before:packages[beforeIndex],after:packages[afterIndex],
      period:{from:year+'-01-01',toExclusive:(year+1)+'-01-01'},
    }).then(data=>{if(active)setResult({data,processedAt:new Date()})},()=>{if(active)setResult(null)})
    return ()=>{active=false}
  },[year,beforeIndex,afterIndex])
  if(result===undefined) return <DeskState kind="loading" title="Memverifikasi dua rilis batas…"/>
  if(!result) return <DeskState kind="error" title="Rilis batas sintetis gagal diverifikasi"/>
  const {replay:{before,after,addedAreaIds,removedAreaIds,changed},provenance}=result.data
  const names=(ids:readonly string[])=>ids.map(id=>areas[id as keyof typeof areas]??id).join(', ')||'—'
  return <>
    <p role="status">{year} WIB · {before.boundary.boundaryVersion.toUpperCase()} → {after.boundary.boundaryVersion.toUpperCase()} · {changed.movedBetweenAreas} pindah wilayah, {changed.lostArea} kehilangan padanan, {changed.gainedArea} mendapat padanan</p>
    <div className="gis-replay-results">
      <VersionSummary projection={before} provenance={provenance.before}/>
      <VersionSummary projection={after} provenance={provenance.after}/>
    </div>
    <p>Wilayah ditambah · {names(addedAreaIds)}</p>
    <p>Wilayah dihapus · {names(removedAreaIds)}</p>
    <p className="desk-page-description">Dihitung {formatWib(result.processedAt)}</p>
  </>
}
