import {useEffect,useState} from 'react'
import {calculateGeographicFixtureCoverage} from '../../../packages/contracts/src/geographic-fixture-coverage'
import {DeskState} from './desk-system'

type BoundaryPackage={
  boundary:{workspaceId:string;datasetId:string;boundaryVersion:string}
  checksumSha256?:string
}
type Coverage=Awaited<ReturnType<typeof calculateGeographicFixtureCoverage>>
const activities=[
  {id:'kunjungan-1',source:'campaign',occurredAt:'2026-03-01T09:00:00+07:00',location:{kind:'recorded',coordinates:[107.56,-6.90],administrativeCode:'timur'}},
  {id:'kunjungan-2',source:'campaign',occurredAt:'2026-04-01T09:00:00+07:00',location:{kind:'recorded',coordinates:[107.52,-6.90],administrativeCode:'utara'}},
  {id:'kunjungan-3',source:'campaign',occurredAt:'2026-05-01T09:00:00+07:00',location:{kind:'missing',reason:'not_recorded'}},
]
const names={utara:'Utara',timur:'Timur',selatan:'Selatan'}

export default function GisActivityCoverage({year,before,after}:{year:number;before:BoundaryPackage;after:BoundaryPackage}) {
  const [result,setResult]=useState<Coverage|null>()
  useEffect(()=>{
    let active=true
    const {workspaceId,datasetId,boundaryVersion}=after.boundary
    const period={from:year+'-01-01',toExclusive:(year+1)+'-01-01'}
    // One recorded fixture plan for 2026. A year without a plan must stay unknown.
    const areaIds=year===2026?[boundaryVersion==='v2'?'timur':'utara','selatan']:null
    void calculateGeographicFixtureCoverage({
      batch:{synthetic:true,workspaceId,datasetId:'catatan-operasional-sintetis',datasetVersion:'1',activities},
      period,before,after,plan:{synthetic:true,workspaceId,datasetId,boundaryVersion,boundaryChecksumSha256:after.checksumSha256,...period,areaIds},
    }).then(data=>{if(active)setResult(data)},()=>{if(active)setResult(null)})
    return ()=>{active=false}
  },[year,before,after])
  if(result===undefined) return <DeskState kind="loading" title="Memeriksa cakupan rencana…"/>
  if(result===null) return <DeskState kind="error" title="Cakupan rencana gagal diverifikasi"/>
  const {scope,totals,coverage}=result
  return <>
    <p className="desk-page-description">{year} WIB · Batas {scope.boundary.boundaryVersion.toUpperCase()} · {scope.activitySource.datasetId} v{scope.activitySource.datasetVersion}. Angka mengukur catatan aktivitas administratif sintetis.</p>
    {coverage.status==='known'?<>
      <p role="status">{coverage.numerator} dari {coverage.denominator} wilayah dalam rencana memiliki catatan aktivitas</p>
      <table className="gis-coverage">
        <caption>Catatan kegiatan per wilayah rencana</caption>
        <thead><tr><th scope="col">Wilayah</th><th scope="col">Catatan</th></tr></thead>
        <tbody>{coverage.areas.map(area=><tr key={area.areaId}>
          <th scope="row">{names[area.areaId as keyof typeof names]??area.areaId}</th><td>{area.records}</td>
        </tr>)}</tbody>
      </table>
      <p>Terpetakan di luar rencana · {coverage.mappedOutsidePlan}</p>
    </>:<p role="status">{coverage.status==='unknown'?'Cakupan belum diketahui. Daftar wilayah rencana tidak tersedia.':'Cakupan belum tersedia. Rencana tidak cocok dengan bukti batas atau periode.'}</p>}
    <p>Total catatan · {totals.records} · Terpetakan · {totals.mapped}</p>
    <p className="desk-page-description">Tanpa lokasi {totals.unmapped.missing} · Di luar batas {totals.unmapped.outside} · Di garis batas {totals.unmapped.edge} · Tumpang tindih {totals.unmapped.overlap}</p>
  </>
}
