import {ACCESS_NOTIFICATIONS_PATH,accessNotificationsPage,agendaBriefing,agendaPage,agendaPath,approvalPath,approvalsPage,
  financePage,financePath,poraEventsPage,poraPath,teamPath,teamTasksPage} from '@ayn/contracts'
import {useEffect,useState} from 'react'
import type {ReactNode,Ref} from 'react'
import {mandateLabel} from './access-labels'
import type {AccessMandate} from './access-labels'
import {notificationLabels} from './access-notifications'
import {agendaDayEntries,agendaPeriod,agendaZone,dateInput} from './agenda-period'
import {DeskLink,DeskMark,DeskSection,DeskState} from './desk-system'
import type {DeskNavigate} from './desk-system'
import {OfficeIcon} from './office-icon'
import {useOfficePage} from './office-page'
import './desk-system.css'
import './office-desk.css'

const dateLabel=new Intl.DateTimeFormat('id-ID',{weekday:'long',day:'numeric',month:'long',timeZone:agendaZone})
const shortDate=new Intl.DateTimeFormat('id-ID',{day:'numeric',month:'short',timeZone:agendaZone})
const time=new Intl.DateTimeFormat('id-ID',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:agendaZone})
const dateTime=new Intl.DateTimeFormat('id-ID',{dateStyle:'medium',timeStyle:'short',timeZone:agendaZone})
const rupiah=new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0})
type Page<T>={page?:T;loading:boolean;error:string;refresh:()=>void}
type AgendaEntry=ReturnType<typeof agendaPage.parse>['entries'][number]
type BriefingEntry=Pick<AgendaEntry,'id'|'title'|'startsAt'|'endsAt'|'hasConflict'>&Partial<Pick<AgendaEntry,'location'>>

const clock=(iso:string)=>time.format(new Date(iso)).replace('.',':')

function useOfficeClock(){
  const [now,setNow]=useState(()=>new Date())
  useEffect(()=>{
    const update=()=>setNow(new Date())
    const id=window.setInterval(update,30_000)
    document.addEventListener('visibilitychange',update)
    return ()=>{window.clearInterval(id);document.removeEventListener('visibilitychange',update)}
  },[])
  return now
}

function Data<T>({result,what,children}:{result:Page<T>;what:string;children:(data:T)=>ReactNode}){
  if(result.loading) return <DeskState kind="loading" title={'Memuat '+what+'…'}/>
  if(!result.page||result.error) return <DeskState kind="error" title={'Belum bisa memuat '+what} action="Coba lagi" onAction={result.refresh}/>
  return children(result.page)
}

function EventBriefing({entry,onNow,now,go}:{entry?:BriefingEntry;onNow:boolean;now:Date;go:DeskNavigate}){
  const begun=entry?Date.parse(entry.startsAt)<=+now:false
  const carry=entry?dateInput(new Date(entry.startsAt))!==dateInput(now):false
  const timeValue=entry?(carry&&onNow?entry.endsAt:entry.startsAt):undefined
  return <>
    <div className="desk-hero-top"><span><i aria-hidden="true"/>{entry?(onNow?'Sedang berlangsung':'Agenda berikutnya'):'Agenda hari ini'}</span><span className="desk-hero-zone">WIB</span></div>
    {entry?<div className="desk-hero-content">
      <div className="desk-hero-time">
        <time dateTime={timeValue}>{timeValue&&clock(timeValue)}</time>
        <span>{carry&&onNow?'Selesai':begun?'Mulai':'Dijadwalkan'}</span>
      </div>
      <h2>{entry.title}</h2>
      {entry.location&&<p className="desk-hero-place"><OfficeIcon name="pin"/>{entry.location}</p>}
      {entry.hasConflict&&<span className="desk-hero-alert">Jadwal berbenturan</span>}
    </div>:<div className="desk-hero-empty"><h2>Tidak ada agenda tersisa.</h2><p>Lihat agenda untuk meninjau hari lain.</p></div>}
    <div className="desk-hero-footer"><DeskLink to="agenda-title" go={go} kind="contrast">Buka agenda</DeskLink>
      {entry&&!carry&&<span>Sampai <time dateTime={entry.endsAt}>{clock(entry.endsAt)}</time></span>}</div>
  </>
}

function RemainingBriefing({endpoint,now,go}:{endpoint:string;now:Date;go:DeskNavigate}) {
  const result=useOfficePage(endpoint,agendaBriefing)
  if(result.error) return <DeskState kind="error" title="Agenda tersisa belum dapat dikonfirmasi"
    detail="Linimasa hanya memuat halaman pertama." action="Coba lagi" onAction={result.refresh}/>
  return <Data result={result} what="agenda tersisa">{briefing=>{
    const entry=briefing.upcoming.find(item=>Date.parse(item.endsAt)>+now)
    // If every returned agenda has since ended, the old batch can't confirm that the rest of the day is empty.
    if(!entry&&briefing.upcoming.length>0) return <DeskState kind="empty" title="Perbarui briefing untuk agenda berikutnya"
      action="Perbarui briefing" onAction={result.refresh}/>
    return <EventBriefing entry={entry} onNow={Boolean(entry&&Date.parse(entry.startsAt)<=+now)} now={now} go={go}/>
  }}</Data>
}

function DayBriefing({workspace,now,go,children}:{workspace:string;now:Date;go:DeskNavigate;children:ReactNode}) {
  const window=agendaPeriod(dateInput(now),'day')
  const range=new URLSearchParams({from:window.start.toISOString(),to:window.end.toISOString()})
  const path=agendaPath(workspace)
  const result=useOfficePage(path+'?'+range,agendaPage)
  const entries=agendaDayEntries(result.page?.entries.filter(entry=>entry.status==='scheduled')??[],window.start,window.end)
  const live=entries.find(entry=>Date.parse(entry.startsAt)<=+now&&Date.parse(entry.endsAt)>+now)
  const next=entries.find(entry=>Date.parse(entry.startsAt)>+now)
  return <>
    <div className="desk-top-grid">
      <section className="desk-hero" aria-label="Briefing agenda">
        <Data result={result} what="briefing">{page=>!live&&!next&&page.next
          ? <RemainingBriefing key={range.toString()} endpoint={path+'/briefing?'+range} now={now} go={go}/>
          : <EventBriefing now={now} entry={live??next} onNow={Boolean(live)} go={go}/>}</Data>
      </section>
      {children}
    </div>
    <DeskSection title="Jadwal hari ini" kicker="Linimasa · WIB" className="desk-schedule" action={<DeskLink to="agenda-title" go={go}>Lihat semua</DeskLink>}>
      <Data result={result} what="jadwal">{page=>entries.length?<><ol className="desk-timeline">
        {entries.slice(0,6).map(entry=>{
          const happened=Date.parse(entry.endsAt)<=+now
          const mark=entry.id===live?.id?'Berlangsung':entry.id===next?.id?'Berikutnya':entry.hasConflict?'Bentrok':null
          const carry=dateInput(new Date(entry.startsAt))!==dateInput(now)
          return <li key={entry.id} data-current={entry.id===live?.id||entry.id===next?.id||undefined} data-past={happened||undefined}>
            <div className="desk-timeline-clock"><time dateTime={entry.startsAt}>{clock(entry.startsAt)}</time>{carry&&<small>Lanjutan</small>}</div>
            <div className="desk-timeline-entry"><div><strong>{entry.title}</strong>
              <small>{entry.location||('Sampai '+clock(entry.endsAt))}</small></div>
              {mark&&<span className="desk-tag" data-tone={entry.hasConflict?'accent':'neutral'}>{mark}</span>}
            </div>
          </li>
        })}
      </ol>{(page.next||entries.length>6)&&<p className="desk-queue-note">Sebagian agenda ditampilkan. Buka Agenda untuk jadwal lainnya.</p>}</>:<DeskState kind="empty"
        title={page.next?'Belum ada agenda aktif pada halaman ini.':'Tidak ada agenda aktif hari ini.'}/>}</Data>
    </DeskSection>
  </>
}

function displayCount(hasPage:boolean,partial:boolean,n:number){
  if(!hasPage) return '—'
  return partial ? n===0?'—':n+'+' : String(n)
}

function ActionQueue({mandate,now,go}:{mandate:AccessMandate;now:Date;go:DeskNavigate}){
  const approvals=useOfficePage(approvalPath(mandate.id),approvalsPage)
  const tasks=useOfficePage(teamPath(mandate.id)+'/tasks',teamTasksPage)
  const waiting=approvals.page?.entries.filter(item=>item.status==='pending'&&item.allowedActions.includes('approve'))??[]
  const due=tasks.page?.entries.filter(item=>item.status!=='completed'&&dateInput(new Date(item.dueAt))<=dateInput(now))
    .sort((a,b)=>Date.parse(a.dueAt)-Date.parse(b.dueAt)||a.id.localeCompare(b.id))??[]
  const late=due.filter(item=>Date.parse(item.dueAt)<+now).length
  return <DeskSection title="Perlu ditindak" kicker="Meja kerja" className="desk-action-queue">
    <ul className="desk-queue-list">
      <li><DeskLink to="approval-title" go={go} kind="row">
        <DeskMark name="approval" tone={waiting.length?'accent':'neutral'}/>
        <span className="desk-row-copy"><strong>Persetujuan</strong><small>{approvals.loading?'Memuat antrean…':approvals.error?'Antrean belum dapat dimuat':waiting[0]?.title??'Tidak ada keputusan pada daftar ini'}</small></span>
        <span className="desk-count" aria-label={waiting.length?waiting.length+' permintaan pada halaman ini':undefined} data-tone={waiting.length?'accent':undefined}>
          {displayCount(!approvals.loading&&!!approvals.page,Boolean(approvals.page?.next),waiting.length)}
        </span>
      </DeskLink></li>
      <li><DeskLink to="team-office-title" go={go} kind="row">
        <DeskMark name="task" tone={late?'accent':'neutral'}/>
        <span className="desk-row-copy"><strong>Tugas jatuh tempo</strong><small>{tasks.loading?'Memuat tugas…':tasks.error?'Daftar tugas belum dapat dimuat':late?late+' terlambat · '+due[0]?.title:due[0]?.title??'Tidak ada tugas jatuh tempo pada daftar ini'}</small></span>
        <span className="desk-count" data-tone={late?'accent':undefined}>{displayCount(!tasks.loading&&!!tasks.page,Boolean(tasks.page?.next),due.length)}</span>
      </DeskLink></li>
    </ul>
    {(approvals.error||tasks.error)&&<DeskState kind="error" title="Sebagian antrean belum dimuat" action="Coba lagi" onAction={()=>{if(approvals.error) approvals.refresh();if(tasks.error) tasks.refresh()}}/>}
    {(approvals.page?.next||tasks.page?.next)&&<p className="desk-queue-note">Jumlah berdasarkan data yang sudah dimuat.</p>}
  </DeskSection>
}

function CashBrief({mandate,go}:{mandate:AccessMandate;go:DeskNavigate}){
  const result=useOfficePage(financePath(mandate.id)+'/entries?book=organization',financePage)
  return <DeskSection title="Kas organisasi" kicker="Posisi tercatat" className="desk-cash" action={<DeskLink to="finance-title" go={go}>Keuangan</DeskLink>}>
    <Data result={result} what="kas">{p=><dl className="desk-cash-ledger">
      <div><dt>Saldo</dt><dd>{rupiah.format(BigInt(p.income)-BigInt(p.expense))}</dd></div>
      <div><dt>Pemasukan</dt><dd>{rupiah.format(BigInt(p.income))}</dd></div>
      <div><dt>Pengeluaran</dt><dd>{rupiah.format(BigInt(p.expense))}</dd></div>
    </dl>}</Data>
  </DeskSection>
}

function ActivityBrief({go}:{go:DeskNavigate}){
  const result=useOfficePage(ACCESS_NOTIFICATIONS_PATH,accessNotificationsPage)
  return <DeskSection title="Aktivitas terbaru" kicker="Sinyal kantor" action={<DeskLink to="access-notifications-title" go={go}>Notifikasi</DeskLink>}>
    <Data result={result} what="aktivitas">{page=>page.entries.length?<ul className="desk-feed">{page.entries.slice(0,3).map(item=><li key={item.id}>
      <DeskMark name="bell" tone={item.readAt?'neutral':'soft'}/><div><strong>{notificationLabels[item.kind]}</strong>
        <small>{item.task?.title||item.approval?.title||item.scope?.workspaceName||'Notifikasi akun'} · {dateTime.format(new Date(item.createdAt))}</small></div>
    </li>)}</ul>:<DeskState kind="empty" title="Belum ada aktivitas terbaru."/>}</Data>
  </DeskSection>
}

function PoraBrief({mandate,go}:{mandate:AccessMandate;go:DeskNavigate}){
  const result=useOfficePage(poraPath(mandate.id)+'/events',poraEventsPage)
  return <DeskSection title="Kegiatan PORA" action={<DeskLink to="pora-title" go={go}>Buka PORA</DeskLink>}>
    <Data result={result} what="kegiatan">{page=>{
      const entries=page.entries.filter(item=>item.status==='active'||item.status==='planned').sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt)).slice(0,3)
      return entries.length?<ul className="desk-feed">{entries.map(item=><li key={item.id}>
        <DeskMark name="folder"/><div><strong>{item.name}</strong><small>{item.status==='active'?'Berjalan':'Direncanakan'} · {shortDate.format(new Date(item.startsAt))}</small></div>
      </li>)}</ul>:<DeskState kind="empty" title="Tidak ada kegiatan aktif pada halaman ini."/>
    }}</Data>
  </DeskSection>
}

export function OfficeSummary({mandate,agendaWorkspace,finance,go,heading,links}:{
  mandate?:AccessMandate;agendaWorkspace?:string;finance?:AccessMandate;go:DeskNavigate;heading:Ref<HTMLHeadingElement>;links:readonly string[]
}){
  const now=useOfficeClock()
  const canReadPora=mandate&&['owner','assistant','event_lead','division_lead','member'].includes(mandate.role)
  const queue=mandate?<ActionQueue mandate={mandate} now={now} go={go}/>:null
  return <section className="ayn-desk desk-theme" aria-labelledby="workspace-title">
    <header className="desk-masthead">
      <div className="desk-masthead-tools">
        <p className="desk-label desk-dateline"><i aria-hidden="true"/>{dateLabel.format(now)}</p>
        {links.includes('gis-title')&&<DeskLink to="gis-title" go={go}><OfficeIcon name="pin"/>Peta wilayah</DeskLink>}
      </div>
      <h1 id="workspace-title" tabIndex={-1} ref={heading}>Ringkasan hari ini</h1>
      {mandate&&<p className="desk-scope">{mandateLabel(mandate)}</p>}
    </header>
    {agendaWorkspace?<DayBriefing workspace={agendaWorkspace} now={now} go={go}>{queue}</DayBriefing>:queue}
    <div className="desk-support">
      {finance&&<CashBrief mandate={finance} go={go}/>}
      <ActivityBrief go={go}/>
      {canReadPora&&<PoraBrief mandate={mandate} go={go}/>}
    </div>
  </section>
}
