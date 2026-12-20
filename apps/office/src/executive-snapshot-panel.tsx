import {executiveSnapshotPath,executiveSnapshotQuery,executiveSnapshotResponse,executiveSnapshotStatus,executiveSnapshotStatusPath} from '../../../packages/contracts/src/executive-snapshot'
import {executiveSnapshotSourceDiagnosis,executiveSnapshotSourcePath} from '../../../packages/contracts/src/executive-snapshot-source'
import type {ExecutiveSnapshotQuery,ExecutiveSnapshotStatus} from '../../../packages/contracts/src/executive-snapshot'
import {useState} from 'react'
import type {FormEvent} from 'react'
import {agendaPeriod,dateInput,shiftDay} from './agenda-period'
import {DeskSection,DeskState} from './desk-system'
import {useOfficePage} from './office-page'
import {V3ReadError} from './v3-fixture-ui'
import {formatWib} from './wib-display'

const stateLabels={
  not_due:'Jadwal analitik belum tiba',
  waiting_for_snapshot:'Menunggu snapshot',
  waiting_for_publication:'Menunggu publikasi',
  published:'Terbit',
}
const diagnosisLabels={
  not_due:'Jadwal pengambilan snapshot belum tiba.',
  waiting_for_manifest:'Daftar sumber sintetis belum tersedia.',
  waiting_for_source:'Bukti sumber belum lengkap hingga batas waktu.',
  invalid_manifest:'Bukti sumber tidak konsisten dan tidak digunakan.',
  ready_not_captured:'Bukti sumber lengkap, tetapi belum ada snapshot tersimpan.',
  already_captured:'Snapshot sudah tersimpan. Pemeriksaan ini tidak menggantinya.',
}
const idNumber=new Intl.NumberFormat('id-ID')

export default function ExecutiveSnapshotPanel({workspace}:{workspace:string}) {
  const [date,setDate]=useState(()=>dateInput(new Date()))
  const [version,setVersion]=useState('v1')
  const [request,setRequest]=useState<{query:ExecutiveSnapshotQuery;attempt:number}>()
  const [invalid,setInvalid]=useState(false)
  function lookup(nextDate:string) {
    const parsed=executiveSnapshotQuery.safeParse({date:nextDate,metricVersion:version.trim()})
    setInvalid(!parsed.success)
    setRequest(previous=>parsed.success?{query:parsed.data,attempt:(previous?.attempt??0)+1}:undefined)
  }
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    lookup(date)
  }
  return <DeskSection title="Snapshot eksekutif" kicker="Agenda kantor · Simulasi">
    <form onSubmit={submit}>
      <div className="agenda-fields">
        <label>Tanggal bisnis (WIB)<input type="date" min="2000-01-01" max="2099-12-31" value={date} required onChange={event=>setDate(event.target.value)}/></label>
        <label>Versi metrik<input value={version} required maxLength={7} onChange={event=>setVersion(event.target.value)}/></label>
      </div>
      <button type="submit" className="native-secondary">Periksa status publikasi</button>
    </form>
    {invalid&&<DeskState kind="error" title="Periksa tanggal bisnis dan versi metrik (misalnya v1)"/>}
    {request&&<SnapshotStatus key={request.attempt} workspace={workspace} query={request.query} previous={day=>{
      setDate(day)
      setVersion(request.query.metricVersion)
      setRequest({query:{date:day,metricVersion:request.query.metricVersion},attempt:request.attempt+1})
    }}/>}
  </DeskSection>
}

function SnapshotStatus({workspace,query,previous}:{workspace:string;query:ExecutiveSnapshotQuery;previous:(date:string)=>void}) {
  const params=new URLSearchParams(query)
  const [diagnose,setDiagnose]=useState(false)
  const result=useOfficePage(executiveSnapshotStatusPath(workspace)+'?'+params,executiveSnapshotStatus)
  if(result.loading) return <DeskState kind="loading" title="Memeriksa status publikasi…"/>
  if(!result.page) return <V3ReadError status={result.status} error={result.error} retry={result.refresh}/>
  const status=result.page
  if(status.businessDate!==query.date||status.metricVersion!==query.metricVersion) return <DeskState kind="error" title="Status publikasi tidak cocok dengan periode yang diminta"/>
  const previousDate=status.previousReportDate
  return <>
    <p role="status">{status.businessDate} WIB · {status.metricVersion} · {stateLabels[status.state]}</p>
    <p className="desk-page-description">Diperiksa {formatWib(status.checkedAt)} · Analitik {formatWib(status.captureDueAt)} · Publikasi {formatWib(status.publishDueAt)}</p>
    {status.state==='waiting_for_snapshot'&&<details className="calendar-utility" onToggle={event=>setDiagnose(event.currentTarget.open)}>
      <summary>Periksa kelengkapan sumber</summary>
      {diagnose&&<SourceDiagnosis workspace={workspace} query={query}/>}
    </details>}
    {status.state==='published'&&<PublishedSnapshot workspace={workspace} params={params} status={status}/>}
    {status.state!=='published'&&previousDate&&previousDate<status.businessDate&&
      <button type="button" className="native-secondary" onClick={()=>previous(previousDate)}>Lihat publikasi sebelumnya · {previousDate}</button>}
  </>
}

function SourceDiagnosis({workspace,query}:{workspace:string;query:ExecutiveSnapshotQuery}) {
  const result=useOfficePage(executiveSnapshotSourcePath(workspace)+'?'+new URLSearchParams(query),executiveSnapshotSourceDiagnosis)
  if(result.loading) return <DeskState kind="loading" title="Memeriksa bukti sumber…"/>
  if(!result.page) return <V3ReadError status={result.status} error={result.error} retry={result.refresh}/>
  if(result.page.businessDate!==query.date||result.page.metricVersion!==query.metricVersion)
    return <DeskState kind="error" title="Bukti sumber tidak cocok dengan periode yang diminta"/>
  return <p role="status">{diagnosisLabels[result.page.reason]} Pemeriksaan sintetis per {formatWib(result.page.observedAt)}; bukan bukti job terjadwal.</p>
}

function PublishedSnapshot({workspace,params,status}:{workspace:string;params:URLSearchParams;status:Extract<ExecutiveSnapshotStatus,{state:'published'}>}) {
  const result=useOfficePage(executiveSnapshotPath(workspace)+'?'+params,executiveSnapshotResponse)
  if(result.loading) return <DeskState kind="loading" title="Memuat snapshot terbit…"/>
  if(!result.page) return <V3ReadError status={result.status} error={result.error} retry={result.refresh}/>
  const snapshot=result.page
  const day=shiftDay(status.businessDate,-1)
  const window=agendaPeriod(day,'day')
  if(snapshot.businessDate!==status.businessDate||snapshot.metricVersion!==status.metricVersion||
    snapshot.publishedAt!==status.publishedAt||snapshot.dataWindow.from!==window.start.toISOString()||snapshot.dataWindow.toExclusive!==window.end.toISOString()) {
    return <DeskState kind="error" title="Snapshot terbit tidak cocok dengan status publikasi" action="Coba lagi" onAction={result.refresh}/>
  }
  return <>
    <dl className="desk-cash-ledger"><div><dt>Agenda kantor aktif yang dimulai pada {day} WIB</dt><dd>{idNumber.format(snapshot.count)}</dd></div></dl>
    <p className="desk-page-description">Terbit {formatWib(snapshot.publishedAt)} · Revisi sumber {snapshot.sourceRevision}</p>
  </>
}
