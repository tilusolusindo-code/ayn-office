import {ACCESS_NOTIFICATIONS_PATH,accessNotificationsPage,agendaPage,agendaPath,approvalPath,approvalsPage,
  financePage,financePath,poraEventsPage,poraPath,teamPath,teamTasksPage} from '@ayn/contracts'
import type {MouseEvent,ReactNode,Ref} from 'react'
import {mandateLabel} from './access-labels'
import type {AccessMandate} from './access-labels'
import {notificationLabels} from './access-notifications'
import {agendaPeriod,agendaZone,dateInput,dateTimeInput} from './agenda-period'
import {OfficeIcon} from './office-icon'
import {useOfficePage} from './office-page'

const date=new Intl.DateTimeFormat('id-ID',{dateStyle:'full',timeZone:agendaZone})
const clock=new Intl.DateTimeFormat('id-ID',{timeStyle:'short',timeZone:agendaZone})
const dateTime=new Intl.DateTimeFormat('id-ID',{dateStyle:'medium',timeStyle:'short',timeZone:agendaZone})
const rupiah=new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0})
type Go=(event:MouseEvent<HTMLAnchorElement>,id:string)=>void
type Page<T>={page?:T;loading:boolean;error:string;refresh:()=>void}

function Group({title,target,link,go,children,zone}:{title:string;target:string;link:string;go:Go;children:ReactNode;zone?:string}) {
  return <section className={'executive-section '+(zone??'')} aria-label={title}>
    <header className="slice-section-head"><h2>{title}</h2>
      <a href={'#'+target} onClick={event=>go(event,target)}>{link}<OfficeIcon name="arrow"/></a></header>
    {children}
  </section>
}

function Result<T>({result,children}:{result:Page<T>;children:(page:T)=>ReactNode}) {
  if (result.loading) return <p className="slice-empty" role="status">Memuat data…</p>
  if (result.error||!result.page) return <p className="slice-empty">
    Data belum dapat dimuat. <button type="button" onClick={result.refresh}>Coba lagi</button>
  </p>
  return children(result.page)
}

function TodaySchedule({workspace,go}:{workspace:string;go:Go}) {
  const today=agendaPeriod(dateInput(new Date()),'day')
  const result=useOfficePage(agendaPath(workspace)+'?'+new URLSearchParams({from:today.start.toISOString(),to:today.end.toISOString()}),agendaPage)
  return <Group title="Jadwal hari ini" target="agenda-title" link="Buka agenda" go={go} zone="executive-schedule">
    <p className="slice-muted">Waktu Jakarta · WIB</p>
    <Result result={result}>{page=>{
      const entries=page.entries.filter(item=>item.status==='scheduled')
      return entries.length?<ol className="briefing-timeline">
        {entries.slice(0,6).map(item=><li key={item.id}>
          <time dateTime={item.startsAt}>{clock.format(new Date(item.startsAt))}</time>
          <div><strong>{item.title}</strong><small>
            {dateInput(new Date(item.startsAt))===dateInput(new Date(item.endsAt))?clock.format(new Date(item.endsAt)):dateTime.format(new Date(item.endsAt))}
            {item.location?' · '+item.location:''}
          </small>{item.hasConflict&&<span className="workspace-status" data-status="pending">Jadwal bentrok</span>}</div>
        </li>)}
      </ol>:<p className="slice-empty">Tidak ada agenda aktif hari ini.</p>
    }}</Result>
  </Group>
}

function ExecutiveFocus({mandate,workspace,go}:{mandate:AccessMandate;workspace?:string;go:Go}) {
  const approvals=useOfficePage(approvalPath(mandate.id),approvalsPage)
  const tasks=useOfficePage(teamPath(mandate.id)+'/tasks',teamTasksPage)
  const pending=approvals.page?.entries.filter(item=>item.status==='pending'&&item.allowedActions.includes('approve'))??[]
  const active=tasks.page?.entries.filter(task=>task.status!=='completed').sort((a,b)=>a.dueAt.localeCompare(b.dueAt))??[]
  const today=dateInput(new Date())
  const urgent=active.filter(task=>dateInput(new Date(task.dueAt))<=today)
  return <>
    <section className="executive-focus" aria-label="Prioritas hari ini">
      <h2>Prioritas hari ini</h2>
      <div>
        <a href="#approval-title" onClick={event=>go(event,'approval-title')}>
          <span className="focus-icon"><OfficeIcon name="approval"/></span>
          <span><strong>{approvals.page?pending.length+(approvals.page.next?'+':''):'—'}</strong><small>Perlu keputusan</small></span>
        </a>
        <a href="#team-office-title" onClick={event=>go(event,'team-office-title')}>
          <span className="focus-icon"><OfficeIcon name="task"/></span>
          <span><strong>{tasks.page?urgent.length+(tasks.page.next?'+':''):'—'}</strong><small>Tenggat hari ini atau lewat</small></span>
        </a>
      </div>
    </section>
    <div className="executive-daily-grid">
      {workspace&&<TodaySchedule workspace={workspace} go={go}/>}
      <Group title="Perlu keputusan" target="approval-title" link="Buka persetujuan" go={go} zone="executive-decisions">
        <Result result={approvals}>{page=>pending.length?<ul className="briefing-list">
          {pending.slice(0,3).map(item=><li key={item.id}><strong>{item.title}</strong>
            <small>{item.requesterEmail} · {dateTime.format(new Date(item.createdAt))}</small></li>)}
        </ul>:<p className="slice-empty">{page.next?'Tidak ada keputusan pada halaman terbaru.':'Tidak ada keputusan yang menunggu Anda.'}</p>}</Result>
      </Group>
      <Group title="Tugas prioritas" target="team-office-title" link="Buka tugas" go={go} zone="executive-tasks">
        <Result result={tasks}>{page=>active.length?<ul className="briefing-list">
          {active.slice(0,3).map(item=><li key={item.id}><strong>{item.title}</strong><small>
            {Date.parse(item.dueAt)<Date.now()?'Terlambat':'Tenggat'} · {dateTime.format(new Date(item.dueAt))}</small></li>)}
        </ul>:<p className="slice-empty">{page.next?'Tidak ada tugas aktif pada halaman terbaru.':'Belum ada tugas aktif.'}</p>}</Result>
      </Group>
    </div>
  </>
}

function PoraSummary({mandate,go}:{mandate:AccessMandate;go:Go}) {
  const result=useOfficePage(poraPath(mandate.id)+'/events',poraEventsPage)
  return <Group title="Kegiatan PORA" target="pora-title" link="Buka PORA" go={go}>
    <Result result={result}>{page=>{
      const entries=page.entries.filter(item=>item.status==='active'||item.status==='planned')
        .sort((a,b)=>a.startsAt.localeCompare(b.startsAt)).slice(0,3)
      return entries.length?<ul className="briefing-list">{entries.map(item=><li key={item.id}>
        <strong>{item.name}</strong><small>{item.status==='active'?'Berjalan':'Direncanakan'} · {dateTime.format(new Date(item.startsAt))}</small>
      </li>)}</ul>:<p className="slice-empty">Tidak ada kegiatan aktif pada halaman ini.</p>
    }}</Result>
  </Group>
}

function FinanceSummary({mandate,go}:{mandate:AccessMandate;go:Go}) {
  const result=useOfficePage(financePath(mandate.id)+'/entries?book=organization',financePage)
  return <Group title="Kas organisasi" target="finance-title" link="Buka keuangan" go={go}>
    <Result result={result}>{page=><dl className="executive-finance">
      <div><dt>Pemasukan tercatat</dt><dd>{rupiah.format(BigInt(page.income))}</dd></div>
      <div><dt>Pengeluaran tercatat</dt><dd>{rupiah.format(BigInt(page.expense))}</dd></div>
    </dl>}</Result>
  </Group>
}

function ActivitySummary({go}:{go:Go}) {
  const result=useOfficePage(ACCESS_NOTIFICATIONS_PATH,accessNotificationsPage)
  return <Group title="Aktivitas terbaru" target="access-notifications-title" link="Buka notifikasi" go={go}>
    <Result result={result}>{page=>page.entries.length?<ul className="briefing-list">
      {page.entries.slice(0,3).map(item=><li key={item.id}><strong>{notificationLabels[item.kind]}</strong>
        <small>{item.task?.title||item.approval?.title||item.scope?.workspaceName||'Notifikasi akun'} · {dateTime.format(new Date(item.createdAt))}</small>
      </li>)}
    </ul>:<p className="slice-empty">Belum ada aktivitas terbaru.</p>}</Result>
  </Group>
}

export function OfficeSummary({mandate,agendaWorkspace,finance,go,heading,links}:{
  mandate?:AccessMandate;agendaWorkspace?:string;finance?:AccessMandate;go:Go;heading:Ref<HTMLHeadingElement>;links:readonly string[]
}) {
  const now=new Date()
  const hour=Number(dateTimeInput(now.toISOString()).slice(11,13))
  const greeting=hour<11?'Selamat pagi':hour<15?'Selamat siang':hour<19?'Selamat sore':'Selamat malam'
  const canReadPora=mandate&&['owner','assistant','event_lead','division_lead','member'].includes(mandate.role)
  return <section className="office-summary executive-home" aria-labelledby="workspace-title">
    <header className="executive-masthead">
      <p>{date.format(now)}</p><h1 id="workspace-title" tabIndex={-1} ref={heading}>Ringkasan kantor</h1>
      <div><span>{greeting}{mandate?' · '+mandateLabel(mandate):''}</span>
        {links.includes('gis-title')&&<a href="#gis-title" onClick={event=>go(event,'gis-title')}><OfficeIcon name="pin"/>Peta wilayah</a>}
      </div>
    </header>
    {mandate&&<ExecutiveFocus mandate={mandate} workspace={agendaWorkspace} go={go}/>}
    <div className="executive-operations">
      {canReadPora&&<PoraSummary mandate={mandate} go={go}/>}
      {finance&&<FinanceSummary mandate={finance} go={go}/>}
      <ActivitySummary go={go}/>
    </div>
  </section>
}
