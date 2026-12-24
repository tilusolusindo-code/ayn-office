import {formatWib} from './wib-display'
import {DeskState} from './desk-system'
import './native-agenda-tasks.css'
import './premium-planning.css'
import './team-mobile.css'
import { OfficeIcon } from './office-icon'
import { teamMembersPage, teamPath, teamTaskCreate, teamTaskView, teamTasksPage } from '@ayn/contracts'
import type { TeamMembersPage, TeamTaskCreate, TeamTasksPage } from '@ayn/contracts'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {followUpTitle} from './task-follow-up'
import type { FormEvent } from 'react'
import { mandateLabel, roleNames } from './access-labels'
import type { AccessMandate } from './access-labels'
import { TaskChecklist } from './team-checklist'
import { TaskAttachments } from './team-attachments'
import { TaskComments } from './team-comments'
import { TaskTransfer } from './team-transfer'
import { agendaPeriod, agendaZone, dateInput } from './agenda-period'
import {taskGroups} from './task-counts'
import {taskNextAction} from './task-work-queue'
import { WorkspaceDetail,useWorkspaceWide } from './workspace-sheet'
import type { ChecklistMutation } from './team-checklist'

const OperationalKpiPanel=lazy(()=>import('./operational-kpi-panel'))

function DivisionIndicators({mandate}:{mandate:AccessMandate}) {
  if(mandate.role!=='division_lead'||!mandate.eventId||!mandate.divisionId)return null
  const {first,next}=agendaPeriod(dateInput(new Date()),'month')
  return <Suspense fallback={null}><OperationalKpiPanel division workspaceId={mandate.workspaceId}
    mandateId={mandate.id} from={first} toExclusive={next}/></Suspense>
}

type Task = TeamTasksPage['entries'][number]
const labels = { assigned: 'Ditugaskan', in_progress: 'Dikerjakan', submitted: 'Menunggu pemeriksaan', completed: 'Selesai' }
const managerRoles = new Set(['owner', 'assistant', 'event_lead', 'division_lead'])
const dueDay=new Intl.DateTimeFormat('id-ID',{day:'2-digit',month:'short',timeZone:agendaZone})
const dueClock=new Intl.DateTimeFormat('id-ID',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:agendaZone})

export type TaskInitialTarget={mandateId:string;itemId:string}

export function TeamPanel({mandates,active,initialTarget}:{
  mandates:AccessMandate[];active:boolean;initialTarget?:TaskInitialTarget
}) {
  const [lastMandate,setLastMandate]=useState('')
  if (!mandates.length) return null
  return <section className="agenda-panel slice-page slice-tasks native-tasks desk-page desk-planning premium-queue" aria-labelledby="team-office-title">
    <header className="queue-title"><h2 id="team-office-title">Tugas</h2></header>
    {active&&<TeamPanelBody mandates={mandates} initialTarget={initialTarget} lastMandate={lastMandate} rememberMandate={setLastMandate}/>}
  </section>
}

function TeamPanelBody({mandates,initialTarget,lastMandate,rememberMandate}:{
  mandates:AccessMandate[];initialTarget?:TaskInitialTarget;lastMandate:string;rememberMandate:(id:string)=>void
}) {
  const [seed,setSeed]=useState(()=>mandates.some(mandate=>mandate.id===initialTarget?.mandateId)?initialTarget:undefined)
  const [selected,setSelected]=useState(()=>seed?.mandateId??lastMandate)
  const mandate=mandates.find(({id})=>id===selected)??mandates[0]
  if (!mandate) return null
  return <div>
    {mandates.length>1&&<label className="queue-scope"><span className="sr-only">Mandat Team Office</span><OfficeIcon name="person"/>
      <select value={mandate.id} onChange={event=>{setSeed(undefined);setSelected(event.target.value);rememberMandate(event.target.value)}}>
        {mandates.map(item=><option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
      </select>
    </label>}
    <TeamWorkspace key={mandate.id} mandate={mandate} initialItemId={seed?.mandateId===mandate.id?seed.itemId:undefined}/>
  </div>
}

function TeamWorkspace({mandate,initialItemId}:{mandate:AccessMandate;initialItemId?:string}) {
  const wide=useWorkspaceWide()
  const [selected,setSelected]=useState<string>()
  const target=useRef(initialItemId)
  const [targetTask,setTargetTask]=useState<Task>()
  const [missingTarget,setMissingTarget]=useState(false)
  const [sheet,setSheet]=useState<'new'|'members'|'filter'>()
  const [search,setSearch]=useState('')
  const [statusFilter,setStatusFilter]=useState('all')
  const [actionableOnly,setActionableOnly]=useState(false)
  const [view,setView]=useState<'all'|'mine'|'team'>('all')
  const [team, setTeam] = useState<TeamMembersPage>()
  const [tasks, setTasks] = useState<TeamTasksPage>()
  const [cursor, setCursor] = useState<TeamTasksPage['next']>(null)
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [draftId, setDraftId] = useState(() => crypto.randomUUID())
  const [followUp,setFollowUp]=useState<{title:string}>()
  const [uncertainCreate,setUncertainCreate]=useState<Readonly<TeamTaskCreate>>()
  const inFlightCreate=useRef(false)
  const base = teamPath(mandate.id)
  const manager = managerRoles.has(mandate.role)

  useEffect(() => {
    const controller = new AbortController()
    const query = cursor ? '?' + new URLSearchParams({ beforeAt: cursor.at, beforeId: cursor.id }) : ''
    void (async () => {
      try {
        const [response, directory] = await Promise.all([
          fetch(base + '/tasks' + query, { cache: 'no-store', signal: controller.signal }),
          manager ? fetch(base + '/members', { cache: 'no-store', signal: controller.signal }) : undefined,
        ])
        if (!response.ok || (directory && !directory.ok)) throw new Error('Team Office unavailable')
        const [work, people] = await Promise.all([response.json(), directory?.json()])
        if (controller.signal.aborted) return
        const firstTasks=teamTasksPage.parse(work)
        setTasks(firstTasks)
        const wanted=target.current
        if(wanted){
          const onPage=firstTasks.entries.find(task=>task.id===wanted)
          const task=onPage??await fetch(base+'/tasks/'+encodeURIComponent(wanted),{cache:'no-store',signal:controller.signal})
            .then(async result=>result.ok?teamTaskView.parse(await result.json()):undefined)
            .catch(()=>undefined)
          if(controller.signal.aborted)return
          if(target.current===wanted){
            const found=task?.id===wanted
            setTargetTask(found&&!onPage?task:undefined)
            setSelected(found?wanted:undefined)
            setMissingTarget(!found)
          }
        }
        if (directory) setTeam(previous=>{
          const first=teamMembersPage.parse(people)
          return previous&&previous.entries.length>first.entries.length?previous:first
        })
      } catch {
        if (!controller.signal.aborted) {
          setTasks(undefined)
          setTargetTask(undefined)
          setError('Tugas belum bisa dimuat.')
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })()
    return () => controller.abort()
  }, [base, cursor, manager, revision])

  function reload(next: TeamTasksPage['next'] = null) {
    setLoading(true)
    setError('')
    setCursor(next)
    setRevision((value) => value + 1)
  }

  async function moreMembers() {
    if (!team?.next || busy) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch(base + '/members?' + new URLSearchParams({ after: team.next }), { cache: 'no-store' })
      if (!response.ok) throw new Error('Directory unavailable')
      const page = teamMembersPage.parse(await response.json())
      setTeam({ ...page, entries: [...team.entries, ...page.entries] })
    } catch {
      setError('Anggota belum bisa dimuat.')
    } finally {
      setBusy(false)
    }
  }

  function openComposer(source?:Task) {
    if (busy || loading) return
    setError('')
    setMessage('')
    if (!uncertainCreate) setFollowUp(source ? {title:followUpTitle(source.title)} : undefined)
    setSheet('new')
  }

  async function sendTask(input:Readonly<TeamTaskCreate>, retry=false) {
    if (!manager || busy || loading || inFlightCreate.current) return
    inFlightCreate.current=true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const response=await fetch(base+'/tasks',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),
      })
      if (!response.ok) {
        if (response.status===408 || response.status>=500 || retry) {
          setUncertainCreate(input)
          setError('Hasil simpan belum pasti. Ulangi permintaan yang sama atau periksa daftar tugas sebelum membuat tugas baru.')
        } else {
          setError('Tugas belum dapat disimpan. Periksa mandat, tenggat dan daftar tugas terbaru.')
        }
        return
      }
      setUncertainCreate(undefined)
      setDraftId(crypto.randomUUID())
      setFollowUp(undefined)
      setMessage('Tugas tersimpan.')
      setSheet(undefined)
      reload()
    } catch {
      setUncertainCreate(input)
      setError('Hasil simpan belum pasti. Ulangi permintaan yang sama, tanpa mengubah isinya.')
    } finally {
      inFlightCreate.current=false
      setBusy(false)
    }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || loading || uncertainCreate) return
    const fields=new FormData(event.currentTarget)
    const due=new Date(String(fields.get('dueAt')))
    const assignee=team?.entries.find(({mandateId})=>fields.get('assignee')===mandateId)
    if (!assignee || !Number.isFinite(due.valueOf()) || due.valueOf()<=Date.now() || due.valueOf()>Date.parse(assignee.expiresAt)) {
      setError('Pilih anggota dan tenggat mendatang dalam masa mandat anggota.')
      return
    }
    const input=teamTaskCreate.safeParse({
      id:draftId,assigneeMandateId:assignee.mandateId,title:fields.get('title'),
      description:fields.get('description'),dueAt:due.toISOString(),
    })
    if (!input.success) {
      setError('Periksa judul dan rincian tugas.')
      return
    }
    await sendTask(Object.freeze(input.data))
  }

  async function updateChecklist(task: Task, mutation: ChecklistMutation) {
    if (busy || loading) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const item = 'itemId' in mutation ? '/' + mutation.itemId : ''
      const response = await fetch(base + '/tasks/' + task.id + '/checklist' + item, {
        method: item ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mutation.input),
      })
      if (response.ok) {
        setMessage('Checklist diperbarui.')
        reload(cursor)
      } else if (response.status === 404 || response.status === 409) {
        reload(cursor)
        setError('Checklist atau akses sudah berubah. Periksa tugas terbaru.')
      } else {
        setError('Checklist belum dapat diperbarui.')
      }
    } catch {
      reload(cursor)
      setError('Hasil perubahan belum dapat dikonfirmasi. Periksa daftar checklist terbaru.')
    } finally {
      setBusy(false)
    }
  }

  async function transition(task: Task, status: Task['status']) {
    if (busy || loading) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const response = await fetch(base + '/tasks/' + task.id, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: task.version, status }),
      })
      if (response.ok) {
        setMessage('Status tugas diperbarui.')
        reload(cursor)
      } else if (response.status === 404 || response.status === 409) {
        reload(cursor)
        setError('Tugas atau akses sudah berubah. Periksa status terbaru.')
      } else {
        setError('Status belum dapat diperbarui.')
      }
    } catch {
      setError('Hasil perubahan belum dapat dikonfirmasi. Muat ulang tugas.')
    } finally {
      setBusy(false)
    }
  }

  const query=search.trim().toLocaleLowerCase('id')
  const visibleTasks=(tasks?.entries??[]).filter(task=>
    (view==='all'||(view==='mine'?task.assigneeMandateId===mandate.id:task.assigneeMandateId!==mandate.id))&&
    (statusFilter==='all'||task.status===statusFilter)&&
    (!actionableOnly||Boolean(taskNextAction(task)))&&
    (!query||[task.title,task.assigneeEmail].some(value=>value.toLocaleLowerCase('id').includes(query))))
    .sort((a,b)=>Number(a.status==='completed')-Number(b.status==='completed')||Date.parse(a.dueAt)-Date.parse(b.dueAt)||a.id.localeCompare(b.id))

  function closeTask() {
    target.current=undefined
    setTargetTask(undefined)
    setSelected(undefined)
  }
  const selectedTask=tasks?.entries.find(task=>task.id===selected)??(targetTask?.id===selected?targetTask:undefined)
  const {groups,overdue,active:unfinished}=taskGroups(visibleTasks,Date.now())

  return <>
    <div className="queue-tools queue-team-tools">
      <div className="queue-segments" role="group" aria-label="Penugasan">
        <button type="button" aria-pressed={view==='all'} onClick={()=>setView('all')}>Semua</button>
        <button type="button" aria-pressed={view==='mine'} onClick={()=>setView('mine')}>Tugas saya</button>
        {manager&&<button type="button" aria-pressed={view==='team'} onClick={()=>setView('team')}>Tim</button>}
      </div>
      <div className="queue-actions">
        {manager&&Boolean(team?.entries.length)&&<button className="agenda-primary queue-main-action" type="button" onClick={()=>openComposer()}><OfficeIcon name="plus"/><span className="task-new-label">Tugas baru</span></button>}
      </div>
    </div>
    {manager&&team&&!team.entries.length&&<p className="queue-notice" role="note">Tombol Tugas baru muncul setelah ada anggota aktif di bawah mandat Anda. Tambahkan anggota lewat Menu, Undangan tim.</p>}
    {loading&&<DeskState kind="loading" title="Memuat tugas…"/>}
    {missingTarget&&<p role="status" className="queue-notice">Tugas tidak tersedia untuk mandat ini atau belum berhasil dimuat.</p>}
    {error&&!selectedTask&&!sheet&&<DeskState kind="error" title={error} action="Coba lagi" onAction={()=>reload(cursor)}/>}
    {message&&!selectedTask&&!sheet&&<p role="status" className="queue-notice">{message}</p>}
    <div className={'task-workspace'+(selectedTask&&wide?' with-task-detail':'')}>
      <div className="queue-list">
        <div className="queue-find queue-team-find">
          <label className="queue-search">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/></svg>
            <input type="search" aria-label="Cari tugas" value={search} placeholder="Cari tugas"
              onChange={event=>setSearch(event.target.value)}/>
          </label>
          <button className="queue-quiet queue-icon" type="button" aria-label={statusFilter!=='all'||actionableOnly?'Filter aktif':'Filter'} title="Filter tugas" data-on={statusFilter!=='all'||actionableOnly} onClick={()=>setSheet('filter')}><OfficeIcon name="tune"/></button>
          {manager&&<button className="queue-quiet queue-icon" type="button" aria-label="Anggota" title="Anggota" onClick={()=>setSheet('members')}><OfficeIcon name="person"/></button>}
        </div>
        {tasks&&!loading&&<p className="queue-counts"><strong>{unfinished} aktif</strong>{Boolean(overdue)&&<> · <strong data-alert>{overdue} terlambat</strong></>}{(tasks.next||cursor)&&' · halaman ini'}</p>}
        {!loading&&tasks&&!visibleTasks.length&&<DeskState kind="empty" title={tasks.entries.length?
          (actionableOnly?'Tidak ada tugas dengan tindakan tersedia pada halaman ini.':'Tidak ada tugas yang cocok.'):'Belum ada tugas pada mandat ini.'}/>}
        {groups.filter(group=>group.items.length>0).map(group=><section className="queue-group" key={group.name} aria-label={group.name}>
          <h3>{group.name} <span>{group.items.length}</span></h3>
          <ul>{group.items.map(task=>{
            const complete=task.checklist.filter(item=>item.completed).length
            return <li key={task.id}><button type="button" className="queue-record queue-task-record"
              aria-expanded={selected===task.id} onClick={()=>{closeTask();setMissingTarget(false);setSelected(task.id)}}>
              <i className="queue-status" data-status={task.status} aria-hidden="true"/>
              <span className="queue-record-copy"><strong>{task.title}</strong>
                <small><span className="queue-person">{task.assigneeEmail}</span><span className="queue-task-state">{labels[task.status]}</span></small>
                {actionableOnly&&<small>{taskNextAction(task)}</small>}
              </span>
              <span className="queue-record-end"><time className="task-row-due" dateTime={task.dueAt} aria-label={formatWib(task.dueAt)}><span>{dueDay.format(new Date(task.dueAt))}</span><span>{dueClock.format(new Date(task.dueAt))} WIB</span></time>
                {task.checklist.length>0&&<small>{complete}/{task.checklist.length} checklist</small>}
              </span>
            </button></li>
          })}</ul>
        </section>)}
        <div className="queue-footer">
          <button className="queue-quiet queue-refresh" type="button" disabled={busy||loading} onClick={()=>reload(cursor)}><OfficeIcon name="refresh"/><span>Perbarui tugas</span></button>
          {cursor&&<button className="queue-quiet" type="button" disabled={loading} onClick={()=>{setSelected(undefined);reload()}}>Halaman awal</button>}
          {tasks?.next&&<button className="queue-quiet" type="button" disabled={loading} onClick={()=>{setSelected(undefined);reload(tasks.next)}}>Halaman tugas berikutnya</button>}
        </div>
      </div>
      {selectedTask&&<WorkspaceDetail title={selectedTask.title} context="Detail tugas" inline={wide} onClose={closeTask}>
        <dl className="slice-detail-facts">
          <div><dt>Penanggung jawab</dt><dd className="queue-person">{selectedTask.assigneeEmail}</dd></div>
          <div><dt>Tenggat</dt><dd>{formatWib(selectedTask.dueAt)}</dd></div>
          <div><dt>Status</dt><dd>{labels[selectedTask.status]}{selectedTask.assignmentGeneration>1?
            ' · Dialihkan '+(selectedTask.assignmentGeneration-1)+' kali':''}</dd></div>
        </dl>
        {selectedTask.description&&<p className="agenda-notes">{selectedTask.description}</p>}
        {error&&<p role="alert">{error}</p>}
        {message&&<p role="status">{message}</p>}
        <div className="slice-action-group queue-detail-actions">
          <button className="queue-quiet queue-refresh" type="button" disabled={busy||loading} onClick={()=>reload(cursor)}><OfficeIcon name="refresh"/><span>Perbarui detail</span></button>
          {manager&&Boolean(team?.entries.length)&&!uncertainCreate&&<button className="queue-quiet" type="button" disabled={busy||loading}
            onClick={()=>openComposer(selectedTask)}><OfficeIcon name="plus"/> Buat tindak lanjut</button>}
          {selectedTask.allowedStatuses.map(status=><button type="button" className={selectedTask.status==='submitted'&&status!=='completed'?'queue-quiet queue-return':'agenda-primary'} key={status} disabled={busy||loading}
            onClick={()=>void transition(selectedTask,status)}>
            {status==='submitted'?'Ajukan pemeriksaan':status==='completed'?'Setujui tugas':
              selectedTask.status==='submitted'?'Kembalikan tugas':'Mulai tugas'}
          </button>)}
        </div>
        <TaskChecklist task={selectedTask} busy={busy} mutate={mutation=>void updateChecklist(selectedTask,mutation)}/>
        <TaskComments key={selectedTask.id+':'+selectedTask.assignmentGeneration} taskPath={base+'/tasks/'+selectedTask.id}
          taskTitle={selectedTask.title} assignmentGeneration={selectedTask.assignmentGeneration}/>
        <TaskAttachments key={'attachments-'+selectedTask.id+':'+selectedTask.assignmentGeneration} taskPath={base+'/tasks/'+selectedTask.id}
          taskTitle={selectedTask.title} assignmentGeneration={selectedTask.assignmentGeneration}/>
        {selectedTask.canTransfer&&<TaskTransfer task={selectedTask} taskPath={base+'/tasks/'+selectedTask.id} busy={busy}
          onResult={saved=>{setMessage(saved?'Tugas dialihkan.':'');reload(cursor)
            if (!saved) setError('Pengalihan atau akses telah berubah. Periksa daftar tugas terbaru.')}}/>}
      </WorkspaceDetail>}
    </div>
    {!selectedTask&&!sheet&&<DivisionIndicators mandate={mandate}/>}
    {sheet==='filter'&&<WorkspaceDetail title="Filter tugas" onClose={()=>setSheet(undefined)}>
      <div className="agenda-fields">
        <label>Penugasan<select value={view} onChange={event=>setView(event.target.value as typeof view)}>
          <option value="all">Semua tugas</option><option value="mine">Tugas saya</option>
          {manager&&<option value="team">Tugas tim</option>}
        </select></label>
        <label>Status<select value={statusFilter} onChange={event=>setStatusFilter(event.target.value)}>
          <option value="all">Semua status</option>
          {Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
        <label><span>Perlu tindakan saya</span><input type="checkbox" checked={actionableOnly} onChange={event=>setActionableOnly(event.target.checked)}/></label>
      </div>
      <button className="agenda-primary" type="button" onClick={()=>setSheet(undefined)}>Tampilkan tugas</button>
    </WorkspaceDetail>}
    {sheet==='members'&&<WorkspaceDetail title="Anggota langsung" onClose={()=>setSheet(undefined)}>
      <ul className="slice-directory">{team?.entries.map(person=><li key={person.mandateId}>
        <strong className="queue-person">{person.email}</strong><small>{[roleNames[person.role],person.eventName,person.divisionName].filter(Boolean).join(' · ')}</small>
        <small>Masa akses sampai {formatWib(person.expiresAt)}</small>
      </li>)}</ul>
      {team&&!team.entries.length&&<p className="slice-empty">Belum ada anggota aktif.</p>}
      {error&&<p role="alert">{error}</p>}
      {team?.next&&<button type="button" disabled={busy} onClick={()=>void moreMembers()}>Muat anggota lain</button>}
    </WorkspaceDetail>}
    {sheet==='new'&&<WorkspaceDetail title={followUp?'Tugas tindak lanjut':'Tugas baru'} onClose={()=>{if(!busy)setSheet(undefined)}}>
      {uncertainCreate ? <>
        <p>Hasil simpan belum pasti. Pengiriman ulang menggunakan ID dan isi yang sama.</p>
        <p><strong>{uncertainCreate.title}</strong></p>
        {error&&<p role="alert">{error}</p>}
        <button className="agenda-primary" type="button" disabled={busy||loading} onClick={()=>void sendTask(uncertainCreate,true)}>Coba ulang pengiriman</button>
      </> : <form className="task-composer" onSubmit={create}>
        {followUp&&<p>Periksa judul, pilih penerima, dan tentukan tenggat. Tugas ini tidak menyalin catatan, checklist, atau lampiran dari tugas asal.</p>}
        <div className="agenda-fields">
          <label>Anggota penerima<select name="assignee" required defaultValue="">
            <option value="" disabled>Pilih anggota</option>
            {team?.entries.map(person=><option key={person.mandateId} value={person.mandateId}>
              {[person.email,roleNames[person.role],person.eventName,person.divisionName].filter(Boolean).join(' · ')}
            </option>)}
          </select></label>
          <label className="task-deadline-field"><span>Tenggat (waktu perangkat)</span><input type="datetime-local" name="dueAt" required/></label>
          <label className="agenda-span">Judul tugas<input name="title" maxLength={160} required defaultValue={followUp?.title??''}/></label>
          <label className="agenda-span">Rincian tugas<textarea name="description" rows={3} maxLength={2000}/></label>
        </div>
        {error&&<p role="alert">{error}</p>}
        <button className="agenda-primary" disabled={busy||loading} type="submit">Simpan tugas</button>
      </form>}
    </WorkspaceDetail>}
  </>
}
