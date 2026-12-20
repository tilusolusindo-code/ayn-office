import {useState} from 'react'
import {compareFixturePerformance} from '../../../packages/contracts/src/fixture-performance-comparison'
import {ExecutiveReplayComparison} from './executive-replay-comparison'
import {DeskSection,DeskState} from './desk-system'

const fixture={
  scope:{workspaceId:'fixture-office',populationId:'fixture-office-agenda',version:'v1'},
  metric:{family:'organizational_performance',id:'fixture-active-agenda-starts',definitionVersion:'v1',unit:'count'},
  boundary:{datasetId:'fixture-boundaries',version:'v1',checksumSha256:'a'.repeat(64),areaId:'fixture-north'},
}
function evidence(year:number,revision:string,value:number,area='fixture-north',boundaryVersion='v1',complete=true) {
  const toExclusive=(year+1)+'-01-01'
  return {...fixture,value,
    boundary:{...fixture.boundary,areaId:area,version:boundaryVersion,checksumSha256:(boundaryVersion==='v1'?'a':'b').repeat(64)},
    period:{cadence:'year',timezone:'Asia/Jakarta',from:year+'-01-01',toExclusive},
    coverage:{methodVersion:'v1',sourceRevision:'fixture-'+revision,verifiedThrough:complete?toExclusive:null,status:complete?'complete':'partial'},
  }
}
const samples=[
  ['Utara 2026 · batas V1',evidence(2026,'north-2026',0)],
  ['Utara 2027 · batas V1',evidence(2027,'north-2027',3)],
  ['Selatan 2026 · batas V1',evidence(2026,'south-2026',2,'fixture-south')],
  ['Utara 2027 · batas V2',evidence(2027,'north-v2-2027',4,'fixture-north','v2')],
  ['Utara 2028 · cakupan parsial',evidence(2028,'north-2028',1,'fixture-north','v1',false)],
] as const
const reasons={
  scope_changed:'Lingkup data berbeda.',
  metric_changed:'Definisi atau satuan indikator berbeda.',
  coverage_changed:'Metode cakupan berbeda.',
  boundary_changed:'Versi atau checksum batas berbeda.',
  period_changed:'Periode atau pembagian waktunya berbeda.',
  area_changed:'Wilayah pembanding tidak sesuai.',
  same_period:'Pilih dua periode yang berbeda.',
  same_area:'Pilih dua wilayah yang berbeda.',
  invalid_evidence:'Bukti fixture tidak dapat dibaca.',
  incomplete_coverage:'Cakupan sumber belum lengkap.',
}
const integer=new Intl.NumberFormat('id-ID')
const signed=new Intl.NumberFormat('id-ID',{signDisplay:'exceptZero'})

export default function ExecutiveEvidenceComparison(scope:{workspaceId:string;mandateId:string}) {
  const [axis,setAxis]=useState<'period'|'geography'>('period')
  const [first,setFirst]=useState(0)
  const [second,setSecond]=useState(1)
  const base=samples[first]!
  const compare=samples[second]!
  const result=compareFixturePerformance({synthetic:true,axis,baseline:base[1],comparison:compare[1]})
  return <DeskSection title="Perbandingan bukti tahunan" kicker="Simulasi organisasi">
    <p className="desk-page-description">Agenda kantor aktif menurut tanggal mulai dalam tahun WIB. Satuan agenda. Sumber berupa fixture untuk menguji kesetaraan bukti.</p>
    <div className="agenda-fields">
      <label>Bandingkan menurut <select value={axis} onChange={event=>{
        const mode=event.target.value==='geography'?'geography':'period'
        setAxis(mode);setFirst(0);setSecond(mode==='period'?1:2)
      }}><option value="period">Periode</option><option value="geography">Wilayah</option></select></label>
      <label>Bukti acuan <select value={first} onChange={event=>setFirst(Number(event.target.value))}>
        {samples.map(([label],index)=><option key={label} value={index}>{label}</option>)}
      </select></label>
      <label>Bukti pembanding <select value={second} onChange={event=>setSecond(Number(event.target.value))}>
        {samples.map(([label],index)=><option key={label} value={index}>{label}</option>)}
      </select></label>
    </div>
    {result.kind==='comparable'?<>
      <p role="status">Bukti sebanding · Selisih {signed.format(result.delta)} agenda</p>
      <dl className="desk-cash-ledger">
        <div><dt>Selisih agenda</dt><dd>{signed.format(result.delta)}</dd></div>
        <div><dt>{base[0]}</dt><dd>{integer.format(result.baseline)}</dd></div>
        <div><dt>{compare[0]}</dt><dd>{integer.format(result.comparison)}</dd></div>
      </dl>
    </>:<DeskState kind="error" title={result.kind==='incomparable'?'Bukti tidak sebanding':'Perbandingan belum tersedia'} detail={reasons[result.reason]}/>}
    <details className="calendar-utility">
      <summary>Sumber dan cakupan</summary>
      <ul>{[base,compare].map(([label,sample],index)=><li key={index}>
        <strong>{label}</strong>
        <p>{sample.coverage.sourceRevision} · Metode {sample.coverage.methodVersion} · {sample.coverage.verifiedThrough?'Terverifikasi hingga batas '+sample.coverage.verifiedThrough:'Watermark belum tersedia'}</p>
      </li>)}</ul>
    </details>
    <ExecutiveReplayComparison {...scope}/>
  </DeskSection>
}
