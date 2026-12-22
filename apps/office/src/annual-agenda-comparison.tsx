import {annualAgendaComparisonPath,annualAgendaComparisonResponse} from '@ayn/contracts'
import {useId,useState} from 'react'
import {DeskState} from './desk-system'
import {useOfficePage} from './office-page'
import {formatWib} from './wib-display'

type Artifact={id:string;year:number;state:string}
type Scope={workspaceId:string;mandateId:string}
type Pair={from:Artifact;to:Artifact}
type Props=Scope&{artifacts:readonly Artifact[]}
const integer=new Intl.NumberFormat('id-ID')
const delta=new Intl.NumberFormat('id-ID',{signDisplay:'exceptZero'})
const monthName=new Intl.DateTimeFormat('id-ID',{month:'long',timeZone:'Asia/Jakarta'})
const months=Array.from({length:12},(_,month)=>monthName.format(new Date(Date.UTC(2024,month,1))))

export function AnnualAgendaComparison({workspaceId,mandateId,artifacts}:Props) {
  const finals=artifacts.filter(entry=>entry.state==='final')
  if(new Set(finals.map(entry=>entry.year)).size<2)return null
  return <ComparisonScope key={JSON.stringify([workspaceId,mandateId,finals.map(a=>[a.id,a.year])])}
    workspaceId={workspaceId} mandateId={mandateId} artifacts={finals}/>
}

function ComparisonScope({workspaceId,mandateId,artifacts}:Props) {
  const title=useId()
  const caveat=useId()
  const [first,setFirst]=useState('')
  const [second,setSecond]=useState('')
  const [pair,setPair]=useState<Pair>()
  const from=artifacts.find(entry=>entry.id===first)
  const to=artifacts.find(entry=>entry.id===second)
  const eligible=from&&to&&from.year!==to.year&&from.id!==to.id

  const options=(excludedYear?:number)=>artifacts.map(entry=>{
    const alternates=artifacts.filter(candidate=>candidate.year===entry.year)
    const ordinal=alternates.length>1?' · pilihan '+(alternates.findIndex(candidate=>candidate.id===entry.id)+1):''
    return <option key={entry.id} value={entry.id} disabled={entry.year===excludedYear}>{entry.year}{ordinal}</option>
  })

  return <section aria-labelledby={title}>
    <h3 id={title}>Bandingkan arsip Agenda</h3>
    <p className="desk-page-description" id={caveat}>Bandingkan jumlah Agenda kantor yang tercatat pada dua arsip final dari tahun berbeda. Selisih bukan ukuran kinerja atau dampak program.</p>
    <form className="agenda-actions" aria-describedby={caveat} onSubmit={event=>{
      event.preventDefault()
      if(eligible)setPair({from,to})
    }}>
      <label>Arsip acuan
        <select required value={first} onChange={event=>{setFirst(event.target.value);setPair(undefined)}}>
          <option value="">Pilih arsip</option>{options(to?.year)}
        </select>
      </label>
      <label>Arsip pembanding
        <select required value={second} onChange={event=>{setSecond(event.target.value);setPair(undefined)}}>
          <option value="">Pilih arsip</option>{options(from?.year)}
        </select>
      </label>
      <button type="submit" className="native-secondary" disabled={!eligible||!!pair}>Bandingkan</button>
    </form>
    {pair&&<ComparisonResult workspaceId={workspaceId} mandateId={mandateId} pair={pair}/>}
  </section>
}

function ComparisonResult({workspaceId,mandateId,pair}:Scope&{pair:Pair}) {
  const query=new URLSearchParams({mandateId,fromArtifactId:pair.from.id,toArtifactId:pair.to.id})
  const result=useOfficePage(annualAgendaComparisonPath(workspaceId)+'?'+query,annualAgendaComparisonResponse)
  const report=result.page
  if(result.loading)return <DeskState kind="loading" title="Membandingkan arsip Agenda…"/>
  if(result.error||!report||report.from.id!==pair.from.id||report.to.id!==pair.to.id||
      report.from.year!==pair.from.year||report.to.year!==pair.to.year)
    return <DeskState kind="error" title="Arsip belum dapat dibandingkan" detail={result.error||undefined}
      action="Coba lagi" onAction={result.refresh}/>
  return <div className="desk-page-description" role="region" aria-label="Hasil perbandingan arsip Agenda">
    <dl className="desk-cash-ledger">
      <div><dt>Agenda tercatat {report.from.year} (acuan)</dt><dd>{integer.format(report.from.total)}</dd></div>
      <div><dt>Agenda tercatat {report.to.year} (pembanding)</dt><dd>{integer.format(report.to.total)}</dd></div>
      <div><dt>Selisih total (pembanding − acuan)</dt><dd>{delta.format(report.totalDelta)}</dd></div>
    </dl>
    <p>Tangkapan acuan: <time dateTime={report.from.capturedAt}>{formatWib(report.from.capturedAt)}</time>.
      {' '}Tangkapan pembanding: <time dateTime={report.to.capturedAt}>{formatWib(report.to.capturedAt)}</time>.</p>
    <details>
      <summary>Selisih per bulan (WIB)</summary>
      <dl className="desk-cash-ledger" aria-label="Selisih Agenda tercatat per bulan">
        {report.monthlyDelta.map((count,index)=><div key={months[index]}>
          <dt>{months[index]}</dt><dd>{delta.format(count)}</dd>
        </div>)}
      </dl>
    </details>
  </div>
}

