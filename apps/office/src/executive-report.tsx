import {agendaPage,agendaPath,approvalPath,approvalsPage,executiveBriefingPath,executiveBriefingRuntimeResponse,financePage,financePath,teamPath,teamTasksPage} from '@ayn/contracts'
import {lazy,Suspense,useId,useState} from 'react'
import type {ReactNode} from 'react'
import {mandateLabel} from './access-labels'
import type {AccessMandate} from './access-labels'
import {agendaPeriod,dateInput} from './agenda-period'
import {DeskLink,DeskSection,DeskState} from './desk-system'
import type {DeskNavigate} from './desk-system'
import {executiveReportMandates,reportAgenda,reportMonthAgenda,reportApprovals,reportBalance,reportScope,reportTasks} from './executive-report-model'
import {useOfficePage} from './office-page'
import {ExecutiveAgendaAnalytics} from './executive-agenda-analytics'
import {executiveBriefingSignals} from './executive-briefing-signals'
import type {Briefing} from './executive-briefing-signals'
import {executiveApprovalQueue,executiveQueueLimit,executiveTaskQueue} from './executive-queue'
import type {ExecutiveDestination,ExecutiveTarget} from './executive-queue'

type Drill=(where:ExecutiveDestination,target:ExecutiveTarget)=>void

import {formatWib} from './wib-display'
import {OfficeIcon} from './office-icon'
import './executive-report-polish.css'
const rupiah=new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0})
const OperationalKpiPanel=lazy(()=>import('./operational-kpi-panel'))
const AnnualAgendaWorkflow=lazy(()=>import('./annual-agenda-workflow').then(module=>({default:module.AnnualAgendaWorkflow})))
const ExecutiveSnapshotPanel=import.meta.env.DEV&&import.meta.env.VITE_AYN_V3_FIXTURES==='true'?lazy(()=>import('./executive-snapshot-panel')):null
const ExecutiveEvidenceComparison=import.meta.env.DEV&&import.meta.env.VITE_AYN_V3_FIXTURES==='true'?lazy(()=>import('./executive-evidence-comparison')):null
const firstReportDay='1000-01-01'
const lastReportDay='9998-12-31'
type QueryResult<T>={page?:T;loading:boolean;error:string;refresh:()=>void}

export default function ExecutiveReport({mandates,go,drill}:{mandates:readonly AccessMandate[];go:DeskNavigate;drill:Drill}) {
  const [selected,setSelected]=useState('')
  const eligible=executiveReportMandates(mandates)
  const mandate=eligible.find(item=>item.id===selected)??eligible[0]
  if (!mandate) return null
  return <>
    {eligible.length>1?<label>Mandat laporan<select value={mandate.id} onChange={event=>setSelected(event.target.value)}>
      {eligible.map(item=><option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
    </select></label>:<p>{mandateLabel(mandate)}</p>}
    <WorkspaceReport key={mandate.id} mandate={mandate} go={go} drill={drill}/>
  </>
}

function Metrics({items,scope}:{items:readonly (readonly [string,string|number])[];scope:string}) {
  return <>
    <dl className="desk-cash-ledger">{items.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    <p className="desk-page-description">{scope}</p>
  </>
}
function Result<T>({what,result,children}:{what:string;result:QueryResult<T>;children:(value:T)=>ReactNode}) {
  if (result.loading) return <DeskState kind="loading" title={'Memuat '+what}/>
  if (result.error||!result.page) return <DeskState kind="error" title={'Tidak dapat memuat '+what} detail={result.error||undefined} action="Coba lagi" onAction={result.refresh}/>
  return children(result.page)
}
type QueueRow={id:string;title:string;date:string;label:string}
function NextActions({title,rows,dateLabel,onOpen}:{
  title:string;rows:readonly QueueRow[];dateLabel:string;onOpen:(id:string)=>void
}) {
  if (!rows.length) return <p className="desk-page-description">Tidak ada tindakan yang tersedia pada halaman ini.</p>
  return <section aria-label={title}>
    <p className="desk-page-description">Maks. {executiveQueueLimit} per halaman · Terlama dahulu</p>
    <ul className="desk-worklist executive-actions">{rows.map(item=><li key={item.id}>
      <button type="button" className="executive-action-row" onClick={()=>onOpen(item.id)}>
        <span className="executive-action-title"><strong>{item.title}</strong><small>{item.label}</small></span>
        <small className="executive-action-date">{dateLabel} · <time dateTime={item.date}>{formatWib(item.date)}</time></small><OfficeIcon name="arrow"/>
      </button>
    </li>)}</ul>
  </section>
}
function BriefingSignals({result,go}:{result:QueryResult<Briefing>;go:DeskNavigate}) {
  const snapshot=result.loading||result.error?undefined:result.page
  const summary=executiveBriefingSignals(snapshot)
  return <DeskSection title="Perlu perhatian" kicker="Briefing saat ini · Mandat aktif">
    {result.loading?<DeskState kind="loading" title="Memuat ringkasan perhatian"/>:
      summary.state==='unavailable'||!snapshot?
        <DeskState kind="error" title="Ringkasan perhatian belum tersedia" detail="Jumlah dari daftar yang belum lengkap tidak digunakan." action="Coba lagi" onAction={result.refresh}/>:
        <>
          <p className="desk-page-description">Tugas dan Persetujuan · Per <time dateTime={snapshot.asOf}>{formatWib(snapshot.asOf)}</time>.
            Ringkasan ini bukan hasil filter tanggal di bawah.</p>
          {summary.signals.length===0?<DeskState kind="empty" title="Tidak ada tugas lewat tenggat atau pengajuan yang perlu keputusan Anda"/>:
            <ul className="desk-worklist">{summary.signals.map(signal=><li key={signal.id}>
              <strong>{signal.count.toLocaleString('id-ID')} · {signal.fact}</strong>
              <p className="desk-page-description">{signal.caption}</p>
              <DeskLink to={signal.destination} go={go}>{signal.action}</DeskLink>
            </li>)}</ul>}
        </>}
  </DeskSection>
}
function WorkspaceReport({mandate,go,drill}:{mandate:AccessMandate;go:DeskNavigate;drill:Drill}) {
  const [asOf,setAsOf]=useState(()=>new Date())
  const [day,setDay]=useState(()=>dateInput(new Date()))
  const [dateDraft,setDateDraft]=useState(day)
  const dateIssue=useId()
  const dateInvalid=dateDraft!==day
  const [agendaView,setAgendaView]=useState<'day'|'month'>('day')
  const period=agendaPeriod(day,agendaView)
  const agenda=useOfficePage(agendaPath(mandate.workspaceId)+'?'+new URLSearchParams({from:period.start.toISOString(),to:period.end.toISOString()}),agendaPage)
  const tasks=useOfficePage(teamPath(mandate.id)+'/tasks',teamTasksPage)
  const approvals=useOfficePage(approvalPath(mandate.id),approvalsPage)
  const briefing=useOfficePage(executiveBriefingPath(mandate.workspaceId)+'?'+new URLSearchParams({mandateId:mandate.id}),executiveBriefingRuntimeResponse)
  const totals=briefing.loading||briefing.error?undefined:briefing.page
  return <>
    <button className="native-secondary" type="button" onClick={()=>{setAsOf(new Date());agenda.refresh();tasks.refresh();approvals.refresh();briefing.refresh()}}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Perbarui agenda dan antrean</span></button>
    <BriefingSignals result={briefing} go={go}/>
    <DeskSection title="Agenda resmi" kicker={agendaView==='day'?'Hari pilihan · WIB':'Bulan pilihan · WIB'} action={<DeskLink to="agenda-title" go={go}>Sumber: Agenda</DeskLink>}>
      <label className="executive-report-date">Tanggal laporan agenda <input type="date" value={dateDraft}
        required min={firstReportDay} max={lastReportDay} aria-invalid={dateInvalid||undefined}
        aria-describedby={dateInvalid?dateIssue:undefined} onChange={event=>{
        const value=event.target.value
        setDateDraft(value)
        const candidate=new Date(value+'T12:00:00Z')
        if (/^\d{4}-\d{2}-\d{2}$/.test(value)&&value>=firstReportDay&&value<=lastReportDay&&Number.isFinite(+candidate)&&candidate.toISOString().slice(0,10)===value) setDay(value)
      }}/></label>
      {dateInvalid&&<p id={dateIssue} role="status" className="desk-page-description">Masukkan tanggal yang valid untuk melihat agenda.</p>}
      <label className="executive-report-date">Periode agenda <select value={agendaView} disabled={dateInvalid} onChange={event=>setAgendaView(event.target.value==='month'?'month':'day')}>
        <option value="day">Harian</option><option value="month">Bulanan</option>
      </select></label>
      {!dateInvalid&&<Result what="agenda" result={agenda}>{page=>agendaView==='month'?
        <Metrics items={[['Agenda aktif mulai bulan ini',reportMonthAgenda(page.entries,mandate.workspaceId,period.first.slice(0,7),page.next===null)??'Belum diketahui']]}
          scope={'Bulan dari tanggal pilihan (WIB). Agenda kantor aktif yang dimulai bulan itu. '+reportScope(page.next)}/>:
        <Metrics items={[['Agenda aktif',reportAgenda(page.entries,period.start,period.end)]]}
          scope={'Agenda kantor aktif pada hari pilihan WIB. '+reportScope(page.next)}/>
      }</Result>}
    </DeskSection>
    <ExecutiveAgendaAnalytics workspaceId={mandate.workspaceId}/>
    {!dateInvalid&&period.first>='2000-01-01'&&period.next<'2100-01-01'&&
      <Suspense fallback={null}><OperationalKpiPanel workspaceId={mandate.workspaceId} mandateId={mandate.id}
        from={period.first} toExclusive={period.next}/></Suspense>}
    <Suspense fallback={null}><AnnualAgendaWorkflow workspaceId={mandate.workspaceId} mandateId={mandate.id}/></Suspense>
    {ExecutiveSnapshotPanel&&mandate.workspaceId.startsWith('fixture-')&&<Suspense fallback={<DeskState kind="loading" title="Memuat panel snapshot…"/>}>
      <ExecutiveSnapshotPanel workspace={mandate.workspaceId}/>
    </Suspense>}
    {ExecutiveEvidenceComparison&&mandate.workspaceId.startsWith('fixture-')&&<Suspense fallback={<DeskState kind="loading" title="Memuat perbandingan bukti…"/>}>
      <ExecutiveEvidenceComparison workspaceId={mandate.workspaceId} mandateId={mandate.id}/>
    </Suspense>}
    <DeskSection title="Tugas tim" kicker="Antrean mandat" action={<DeskLink to="team-office-title" go={go}>Sumber: Tugas</DeskLink>}>
      <Result what="tugas" result={tasks}>{page=>{
        const counts=totals?.tasks??reportTasks(page.entries,asOf)
        return <><Metrics items={[['Belum selesai',counts.open],['Lewat tenggat',counts.overdue],['Diajukan untuk ditinjau',counts.submitted]]}
          scope={totals?'Seluruh tugas yang dapat dibaca pada mandat ini · Per '+formatWib(totals.asOf)+'. Daftar tindakan tetap dari halaman aktif.':reportScope(page.next)+' Tenggat dihitung per '+formatWib(asOf)+'. Tugas selesai tidak dihitung.'}/>
          <NextActions title="Tugas yang bisa ditindak" rows={executiveTaskQueue(page.entries)} dateLabel="Tenggat"
            onOpen={itemId=>drill('team-office-title',{mandateId:mandate.id,itemId})}/>
        </>
      }}</Result>
    </DeskSection>
    <DeskSection title="Persetujuan" kicker="Antrean mandat" action={<DeskLink to="approval-title" go={go}>Sumber: Persetujuan</DeskLink>}>
      <Result what="persetujuan" result={approvals}>{page=>
        <><Metrics items={[['Dapat Anda putuskan',totals?.approvals.pendingReview??reportApprovals(page.entries)]]}
          scope={totals?'Seluruh pengajuan yang dapat Anda putuskan pada mandat ini · Per '+formatWib(totals.asOf)+'. Daftar tindakan tetap dari halaman aktif.':reportScope(page.next)+' Hanya pengajuan yang bisa Anda putuskan.'}/>
          <NextActions title="Pengajuan yang bisa diputuskan" rows={executiveApprovalQueue(page.entries)} dateLabel="Diajukan"
            onOpen={itemId=>drill('approval-title',{mandateId:mandate.id,itemId})}/>
        </>
      }</Result>
    </DeskSection>
    {mandate.role==='owner'&&<CashReport mandate={mandate} go={go}/>}
  </>
}
function CashReport({mandate,go}:{mandate:AccessMandate;go:DeskNavigate}) {
  const cash=useOfficePage(financePath(mandate.id)+'/entries?book=organization',financePage)
  return <DeskSection title="Buku kas organisasi" kicker="Posisi tercatat" action={<DeskLink to="finance-title" go={go}>Sumber: Keuangan</DeskLink>}>
    <Result what="buku kas" result={cash}>{page=><Metrics items={[
      ['Saldo yang tercatat',rupiah.format(reportBalance(page))],['Pemasukan tercatat',rupiah.format(BigInt(page.income))],['Pengeluaran tercatat',rupiah.format(BigInt(page.expense))],
    ]} scope="Buku kas organisasi · Semua tanggal · Di luar buku event."/>}</Result>
    <button className="native-secondary" type="button" onClick={cash.refresh}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Perbarui buku kas</span></button>
  </DeskSection>
}
