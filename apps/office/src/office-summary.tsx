import { ACCESS_NOTIFICATIONS_PATH, accessNotificationsPage, agendaPage, agendaPath, approvalPath, approvalsPage, financePage, financePath, teamPath, teamTasksPage } from '@ayn/contracts'
import { useState } from 'react'
import type { MouseEvent, ReactNode, Ref } from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'
import { notificationLabels } from './access-notifications'
import { agendaPeriod, dateInput } from './agenda-period'
import { OfficeIcon } from './office-icon'
import { useOfficePage } from './office-page'

const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'full' })
const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' })
const short = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' })
const weekday = new Intl.DateTimeFormat('id-ID', { weekday: 'short' })
const datetime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'short', timeStyle: 'short' })
const rupiah = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })
const time = (value: string) => new Date(value)
type Go = (event: MouseEvent<HTMLAnchorElement>, id: string) => void
type Page<T> = { page?: T; loading: boolean; error: string; refresh: () => void }

function Block({ label, target, go, children }: { label: string; target: string; go: Go; children: ReactNode }) {
  return <section className={target==='agenda-title'?'summary-block summary-agenda':'summary-block'} aria-label={label}>
    <header><h3>{label}</h3><a href={'#'+target} onClick={event=>go(event,target)}>Lihat semua</a></header>
    {children}
  </section>
}

function Result<T>({ result, children }: { result: Page<T>; children: (page: T) => ReactNode }) {
  if (result.loading) return <p className="summary-state" role="status">Memuat data…</p>
  if (result.error || !result.page) return <p className="summary-state">
    Data belum dapat dimuat. <button type="button" onClick={result.refresh}>Coba lagi</button>
  </p>
  return children(result.page)
}

function SummaryAgenda({workspace,go}: {workspace:string;go:Go}) {
  const [today] = useState(()=>dateInput(new Date()))
  const [day,setDay] = useState(today)
  const {start,end} = agendaPeriod(day,'day')
  const {start:week} = agendaPeriod(today,'week')
  const range = new URLSearchParams({ from:start.toISOString(), to:end.toISOString() })
  const result=useOfficePage(agendaPath(workspace)+'?'+range,agendaPage)
  return <Block label="Jadwal Anda" target="agenda-title" go={go}>
    <div className="summary-week" aria-label="Hari dalam minggu ini">
      {Array.from({length:7},(_,i)=>{
        const value=new Date(week)
        value.setDate(week.getDate()+i)
        const key=dateInput(value)
        return <button key={key} type="button" aria-label={date.format(value)} aria-pressed={day===key} onClick={()=>setDay(key)}>
          <small>{weekday.format(value)}</small><strong>{value.getDate()}</strong>
        </button>
      })}
    </div>
    <Result result={result}>{page=>{
      const entries=page.entries.filter(item=>item.status!=='cancelled')
      return entries.length?<ul className="summary-records">{entries.slice(0,4).map(item=><li key={item.id}>
        <time className="summary-clock" dateTime={item.startsAt}>{clock.format(time(item.startsAt))}</time>
        <div><strong>{item.title}</strong><small>{item.location||'Lokasi belum ditentukan'} · {clock.format(time(item.endsAt))}</small></div>
      </li>)}</ul>:<p className="summary-state">Tidak ada agenda aktif di halaman ini.</p>
    }}</Result>
  </Block>
}

function ScopedSummary({mandate,go,agendaWorkspace}: {mandate:AccessMandate;go:Go;agendaWorkspace?:string}) {
  const tasks=useOfficePage(teamPath(mandate.id)+'/tasks',teamTasksPage)
  const approvals=useOfficePage(approvalPath(mandate.id),approvalsPage)
  const pending=approvals.page?.entries.filter(x=>x.status==='pending'&&x.reviewAvailable)??[]
  const active=tasks.page?.entries.filter(item=>item.status!=='completed').sort((a,b)=>a.dueAt.localeCompare(b.dueAt))??[]
  return <>
    <div className="summary-snapshot" aria-label="Angka ringkas untuk mandat ini">
      <a href="#approval-title" onClick={event=>go(event,'approval-title')}>
        <span>Perlu persetujuan</span><strong>{approvals.loading||approvals.error?'—':pending.length+(approvals.page?.next?'+':'')}</strong>
      </a>
      <a href="#team-office-title" onClick={event=>go(event,'team-office-title')}>
        <span>Tugas aktif</span><strong>{tasks.loading||tasks.error?'—':active.length+(tasks.page?.next?'+':'')}</strong>
      </a>
    </div>
    {agendaWorkspace&&<SummaryAgenda workspace={agendaWorkspace} go={go} />}
    <Block label="Perlu persetujuan" target="approval-title" go={go}>
      <Result result={approvals}>{page=>{
        return pending.length?<ul className="summary-records">{pending.slice(0,3).map(item=><li key={item.id}>
          <div><strong>{item.title}</strong><small>Menunggu keputusan · {short.format(time(item.createdAt))}</small></div>
        </li>)}</ul>:<p className="summary-state">{page.next?'Tidak ada yang perlu ditinjau pada halaman terbaru.':'Tidak ada pengajuan yang menunggu keputusan Anda.'}</p>
      }}</Result>
    </Block>
    <Block label="Tugas prioritas" target="team-office-title" go={go}>
      <Result result={tasks}>{page=>{
        return active.length?<ul className="summary-records">{active.slice(0,4).map(item=><li key={item.id}>
          <div><strong>{item.title}</strong><small>Tenggat · {datetime.format(time(item.dueAt))}</small></div>
        </li>)}</ul>:<p className="summary-state">{page.next?'Tidak ada tugas aktif pada halaman terbaru.':'Belum ada tugas aktif pada mandat ini.'}</p>
      }}</Result>
    </Block>
  </>
}

function Upcoming({workspace,go}:{workspace:string;go:Go}) {
  const {end:start}=agendaPeriod(dateInput(new Date()),'day')
  const end=new Date(start)
  end.setDate(start.getDate()+7)
  const result=useOfficePage(agendaPath(workspace)+'?'+new URLSearchParams({from:start.toISOString(),to:end.toISOString()}),agendaPage)
  return <Block label="Agenda mendatang" target="agenda-title" go={go}>
    <Result result={result}>{page=>{
      const entries=page.entries.filter(item=>item.status==='scheduled').slice(0,4)
      return entries.length?<ul className="summary-records">{entries.map(item=><li key={item.id}>
        <time className="summary-clock" dateTime={item.startsAt}>{short.format(time(item.startsAt))}</time>
        <div><strong>{item.title}</strong><small>{clock.format(time(item.startsAt))}{item.location?' · '+item.location:''}</small></div>
      </li>)}</ul>:<p className="summary-state">Belum ada agenda terjadwal dalam tujuh hari ke depan.</p>
    }}</Result>
  </Block>
}

function SummaryFinance({mandate,go}:{mandate:AccessMandate;go:Go}) {
  const cash=useOfficePage(financePath(mandate.id)+'/entries?book=organization',financePage)
  return <Block label="Ringkasan keuangan" target="finance-title" go={go}>
    <Result result={cash}>{page=><dl className="summary-totals">
      <div><dt>Pemasukan</dt><dd>{rupiah.format(BigInt(page.income))}</dd></div>
      <div><dt>Pengeluaran</dt><dd>{rupiah.format(BigInt(page.expense))}</dd></div>
    </dl>}</Result>
  </Block>
}

function SummaryActivity({go}:{go:Go}) {
  const activity=useOfficePage(ACCESS_NOTIFICATIONS_PATH,accessNotificationsPage)
  return <Block label="Aktivitas terbaru" target="access-notifications-title" go={go}>
    <Result result={activity}>{page=>page.entries.length?<ul className="summary-records">
      {page.entries.slice(0,3).map(item=><li key={item.id}><div>
        <strong>{notificationLabels[item.kind]}</strong>
        <small>{item.task?.title||item.approval?.title||item.scope?.workspaceName||'Notifikasi akun'} · {datetime.format(time(item.createdAt))}</small>
      </div></li>)}
    </ul>:<p className="summary-state">Belum ada pemberitahuan pada akun ini.</p>}</Result>
  </Block>
}

export function OfficeSummary({mandate,agendaWorkspace,finance,go,heading,links}:{
  mandate?:AccessMandate;agendaWorkspace?:string;finance?:AccessMandate;go:Go;heading:Ref<HTMLHeadingElement>;links:readonly string[]
}) {
  return <section className="office-summary" aria-labelledby="workspace-title">
    <header className="office-summary-head">
      <p>{date.format(new Date())}</p>
      <h1 ref={heading} id="workspace-title" tabIndex={-1}>Ringkasan kantor</h1>
      {mandate&&<p>{mandateLabel(mandate)}</p>}
    </header>
    {(links.includes('pora-title')||links.includes('gis-title'))&&<nav className="summary-shortcuts" aria-label="Pintasan operasional">
      {links.includes('pora-title')&&<a href="#pora-title" onClick={event=>go(event,'pora-title')}><OfficeIcon name="folder"/>Kegiatan PORA</a>}
      {links.includes('gis-title')&&<a href="#gis-title" onClick={event=>go(event,'gis-title')}><OfficeIcon name="pin"/>Peta wilayah</a>}
    </nav>}
    <div className="summary-grid">
      {mandate&&<ScopedSummary mandate={mandate} agendaWorkspace={agendaWorkspace} go={go} />}
      {finance&&<SummaryFinance mandate={finance} go={go} />}
      {agendaWorkspace&&<Upcoming workspace={agendaWorkspace} go={go}/>}
      <SummaryActivity go={go} />
    </div>
  </section>
}
