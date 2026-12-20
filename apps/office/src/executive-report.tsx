import {agendaPage,agendaPath,approvalPath,approvalsPage,financePage,financePath,teamPath,teamTasksPage} from '@ayn/contracts'
import {useState} from 'react'
import type {ReactNode} from 'react'
import {mandateLabel} from './access-labels'
import type {AccessMandate} from './access-labels'
import {agendaPeriod,agendaZone,dateInput} from './agenda-period'
import {DeskLink,DeskSection,DeskState} from './desk-system'
import type {DeskNavigate} from './desk-system'
import {executiveReportMandates,reportAgenda,reportApprovals,reportBalance,reportScope,reportTasks} from './executive-report-model'
import {useOfficePage} from './office-page'

const stamp=new Intl.DateTimeFormat('id-ID',{dateStyle:'medium',timeStyle:'short',timeZone:agendaZone})
const rupiah=new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0})
type QueryResult<T>={page?:T;loading:boolean;error:string;refresh:()=>void}

export default function ExecutiveReport({mandates,go}:{mandates:readonly AccessMandate[];go:DeskNavigate}) {
  const [selected,setSelected]=useState('')
  const eligible=executiveReportMandates(mandates)
  const mandate=eligible.find(item=>item.id===selected)??eligible[0]
  if (!mandate) return null
  return <>
    {eligible.length>1?<label>Mandat laporan<select value={mandate.id} onChange={event=>setSelected(event.target.value)}>
      {eligible.map(item=><option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
    </select></label>:<p>{mandateLabel(mandate)}</p>}
    <WorkspaceReport key={mandate.id} mandate={mandate} go={go}/>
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
function WorkspaceReport({mandate,go}:{mandate:AccessMandate;go:DeskNavigate}) {
  const [asOf,setAsOf]=useState(()=>new Date())
  const [day,setDay]=useState(()=>dateInput(new Date()))
  const period=agendaPeriod(day,'day')
  const agenda=useOfficePage(agendaPath(mandate.workspaceId)+'?'+new URLSearchParams({from:period.start.toISOString(),to:period.end.toISOString()}),agendaPage)
  const tasks=useOfficePage(teamPath(mandate.id)+'/tasks',teamTasksPage)
  const approvals=useOfficePage(approvalPath(mandate.id),approvalsPage)
  return <>
    <p className="desk-page-description">Ringkasan baca-saja untuk satu mandat. Agenda pribadi tidak dihitung.</p>
    <button className="native-secondary" type="button" onClick={()=>{setAsOf(new Date());agenda.refresh();tasks.refresh();approvals.refresh()}}>Perbarui agenda dan antrean</button>
    <DeskSection title="Agenda resmi" kicker="Hari pilihan · WIB" action={<DeskLink to="agenda-title" go={go}>Sumber: Agenda</DeskLink>}>
      <label>Tanggal laporan agenda <input type="date" value={day} onChange={event=>{
        const value=event.target.value
        const candidate=new Date(value+'T12:00:00Z')
        if (/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(+candidate)&&candidate.toISOString().slice(0,10)===value) setDay(value)
      }}/></label>
      <Result what="agenda" result={agenda}>{page=>
        <Metrics items={[['Agenda aktif',reportAgenda(page.entries,period.start,period.end)]]}
          scope={'Agenda kantor yang beririsan dengan hari pilihan WIB. '+reportScope(page.next)}/>
      }</Result>
    </DeskSection>
    <DeskSection title="Tugas tim" kicker="Antrean mandat" action={<DeskLink to="team-office-title" go={go}>Sumber: Tugas</DeskLink>}>
      <Result what="tugas" result={tasks}>{page=>{
        const counts=reportTasks(page.entries,asOf)
        return <Metrics items={[['Belum selesai',counts.open],['Lewat tenggat',counts.overdue],['Diajukan untuk ditinjau',counts.submitted]]}
          scope={reportScope(page.next)+' Tenggat dihitung per '+stamp.format(asOf)+' WIB; tugas selesai tidak dihitung.'}/>
      }}</Result>
    </DeskSection>
    <DeskSection title="Persetujuan" kicker="Antrean mandat" action={<DeskLink to="approval-title" go={go}>Sumber: Persetujuan</DeskLink>}>
      <Result what="persetujuan" result={approvals}>{page=>
        <Metrics items={[['Dapat Anda putuskan',reportApprovals(page.entries)]]}
          scope={reportScope(page.next)+' Hanya pengajuan tertunda yang dapat Anda setujui atau tolak.'}/>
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
    ]} scope="Total transaksi tercatat pada buku organisasi tanpa lingkup event. Tidak mengikuti tanggal agenda."/>}</Result>
    <button className="native-secondary" type="button" onClick={cash.refresh}>Perbarui buku kas</button>
  </DeskSection>
}
