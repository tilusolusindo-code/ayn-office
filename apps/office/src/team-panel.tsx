import {DeskState} from './desk-system'
import './native-agenda-tasks.css'
import './premium-planning.css'
import { OfficeIcon } from './office-icon'
import { teamMembersPage, teamPath, teamTaskCreate, teamTasksPage } from '@ayn/contracts'
import type { TeamMembersPage, TeamTasksPage } from '@ayn/contracts'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { mandateLabel, roleNames } from './access-labels'
import type { AccessMandate } from './access-labels'
import { TaskChecklist } from './team-checklist'
import { TaskAttachments } from './team-attachments'
import { TaskComments } from './team-comments'
import { TaskTransfer } from './team-transfer'
import { agendaZone,dateInput } from './agenda-period'
import { WorkspaceDetail,useWorkspaceWide } from './workspace-sheet'
import type { ChecklistMutation } from './team-checklist'

type Task = TeamTasksPage['entries'][number]
const labels = { assigned: 'Ditugaskan', in_progress: 'Dikerjakan', submitted: 'Menunggu pemeriksaan', completed: 'Selesai' }
const managerRoles = new Set(['owner', 'assistant', 'event_lead', 'division_lead'])
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short',timeZone:agendaZone })

export function TeamPanel({ mandates,active }: { mandates: AccessMandate[];active:boolean }) {
  const [selected, setSelected] = useState('')
  const mandate = mandates.find(({ id }) => id === selected) ?? mandates[0]
  if (!mandate) return null

  return (
    <section className="agenda-panel slice-page slice-tasks native-tasks desk-page desk-planning premium-queue" aria-labelledby="team-office-title">
      <header className="queue-title"><h2 id="team-office-title">Tugas</h2></header>
      {active && (
        <div>
          {mandates.length>1&&<label className="queue-scope"><span className="sr-only">Mandat Team Office</span><OfficeIcon name="person"/>
            <select value={mandate.id} onChange={(event) => setSelected(event.target.value)}>
              {mandates.map((item) => <option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
            </select>
          </label>}
          <TeamWorkspace key={mandate.id} mandate={mandate} />
        </div>
      )}
    </section>
  )
}

function TeamWorkspace({ mandate }: { mandate: AccessMandate }) {
  const wide=useWorkspaceWide()
  const [selected,setSelected]=useState<string>()
  const [sheet,setSheet]=useState<'new'|'members'|'filter'>()
  const [search,setSearch]=useState('')
  const [statusFilter,setStatusFilter]=useState('all')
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
        setTasks(teamTasksPage.parse(work))
        if (directory) setTeam(previous=>{
          const first=teamMembersPage.parse(people)
          return previous&&previous.entries.length>first.entries.length?previous:first
        })
      } catch {
        if (!controller.signal.aborted) {
          setTasks(undefined)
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

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || loading) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const due = new Date(String(fields.get('dueAt')))
    const assignee = team?.entries.find(({ mandateId }) => fields.get('assignee') === mandateId)
    if (!assignee || !Number.isFinite(due.valueOf()) || due.valueOf() <= Date.now() || due.valueOf() > Date.parse(assignee.expiresAt)) {
      setError('Pilih anggota dan tenggat mendatang dalam masa mandat anggota.')
      return
    }
    const input = teamTaskCreate.safeParse({
      id: draftId, assigneeMandateId: assignee.mandateId, title: fields.get('title'),
      description: fields.get('description'), dueAt: due.toISOString(),
    })
    if (!input.success) {
      setError('Periksa judul dan rincian tugas.')
      return
    }

    setBusy(true)
    setError('')
    setMessage('')
    try {
      const response = await fetch(base + '/tasks', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input.data),
      })
      if (!response.ok) {
        setError('Tugas belum dapat disimpan. Periksa mandat, tenggat dan daftar tugas terbaru.')
        return
      }
      form.reset()
      setDraftId(crypto.randomUUID())
      setMessage('Tugas tersimpan.')
      setSheet(undefined)
      reload()
    } catch {
      setError('Penyimpanan belum dapat dikonfirmasi. Coba ulang untuk memeriksa pengiriman ini.')
    } finally {
      setBusy(false)
    }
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
    (!query||[task.title,task.assigneeEmail].some(value=>value.toLocaleLowerCase('id').includes(query))))
    .sort((a,b)=>Number(a.status==='completed')-Number(b.status==='completed')||Date.parse(a.dueAt)-Date.parse(b.dueAt)||a.id.localeCompare(b.id))

  const today=dateInput(new Date())
  const now=Date.now()
  const selectedTask=tasks?.entries.find(task=>task.id===selected)
  const groups=[
    {name:'Terlambat',items:visibleTasks.filter(task=>task.status!=='completed'&&Date.parse(task.dueAt)<now)},
    {name:'Hari ini',items:visibleTasks.filter(task=>task.status!=='completed'&&Date.parse(task.dueAt)>=now&&dateInput(new Date(task.dueAt))===today)},
    {name:'Mendatang',items:visibleTasks.filter(task=>task.status!=='completed'&&Date.parse(task.dueAt)>=now&&dateInput(new Date(task.dueAt))!==today)},
    {name:'Selesai',items:visibleTasks.filter(task=>task.status==='completed')},
  ]
  const overdue=tasks?.entries.filter(task=>task.status!=='completed'&&Date.parse(task.dueAt)<now).length
  const unfinished=tasks?.entries.filter(task=>task.status!=='completed').length

  return <>
    <div className="queue-tools queue-team-tools">
      <div className="queue-segments" role="group" aria-label="Penugasan">
        <button type="button" aria-pressed={view==='all'} onClick={()=>setView('all')}>Semua</button>
        <button type="button" aria-pressed={view==='mine'} onClick={()=>setView('mine')}>Tugas saya</button>
        {manager&&<button type="button" aria-pressed={view==='team'} onClick={()=>setView('team')}>Tim</button>}
      </div>
      <div className="queue-actions">
        {manager&&Boolean(team?.entries.length)&&<button className="agenda-primary queue-main-action" type="button" onClick={()=>setSheet('new')}><OfficeIcon name="plus"/> Tugas baru</button>}
      </div>
    </div>
    {loading&&<DeskState kind="loading" title="Memuat tugas…"/>}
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
          <button className="queue-quiet queue-icon" type="button" aria-label={statusFilter!=='all'?'Filter aktif':'Filter'} title="Filter status" data-on={statusFilter!=='all'} onClick={()=>setSheet('filter')}><OfficeIcon name="tune"/></button>
          {manager&&<button className="queue-quiet queue-icon" type="button" aria-label="Anggota" title="Anggota" onClick={()=>setSheet('members')}><OfficeIcon name="person"/></button>}
        </div>
        {tasks&&!loading&&<p className="queue-counts"><strong>{unfinished} aktif</strong>{Boolean(overdue)&&<> · <strong data-alert>{overdue} terlambat</strong></>}{(tasks.next||cursor)&&' · halaman ini'}</p>}
        {!loading&&tasks&&!visibleTasks.length&&<DeskState kind="empty" title={tasks.entries.length?
          'Tidak ada tugas yang cocok.':'Belum ada tugas pada mandat ini.'}/>}
        {groups.filter(group=>group.items.length>0).map(group=><section className="queue-group" key={group.name} aria-label={group.name}>
          <h3>{group.name} <span>{group.items.length}</span></h3>
          <ul>{group.items.map(task=>{
            const complete=task.checklist.filter(item=>item.completed).length
            return <li key={task.id}><button type="button" className="queue-record queue-task-record"
              aria-expanded={selected===task.id} onClick={()=>setSelected(task.id)}>
              <i className="queue-status" data-status={task.status} aria-hidden="true"/>
              <span className="queue-record-copy"><strong>{task.title}</strong>
                <small><span className="queue-person">{task.assigneeEmail}</span><span className="queue-task-state">{labels[task.status]}</span></small>
              </span>
              <span className="queue-record-end"><time dateTime={task.dueAt}>{dateTime.format(new Date(task.dueAt))} WIB</time>
                {task.checklist.length>0&&<small>{complete}/{task.checklist.length} checklist</small>}
              </span>
            </button></li>
          })}</ul>
        </section>)}
        <div className="queue-footer">
          <button className="queue-quiet queue-refresh" type="button" disabled={busy||loading} onClick={()=>reload(cursor)}><OfficeIcon name="refresh"/> Perbarui tugas</button>
          {cursor&&<button className="queue-quiet" type="button" disabled={loading} onClick={()=>{setSelected(undefined);reload()}}>Halaman awal</button>}
          {tasks?.next&&<button className="queue-quiet" type="button" disabled={loading} onClick={()=>{setSelected(undefined);reload(tasks.next)}}>Halaman tugas berikutnya</button>}
        </div>
      </div>
      {selectedTask&&<WorkspaceDetail title={selectedTask.title} context="Detail tugas" inline={wide} onClose={()=>setSelected(undefined)}>
        <dl className="slice-detail-facts">
          <div><dt>Penanggung jawab</dt><dd className="queue-person">{selectedTask.assigneeEmail}</dd></div>
          <div><dt>Tenggat · WIB</dt><dd>{dateTime.format(new Date(selectedTask.dueAt))}</dd></div>
          <div><dt>Status</dt><dd>{labels[selectedTask.status]}{selectedTask.assignmentGeneration>1?
            ' · Dialihkan '+(selectedTask.assignmentGeneration-1)+' kali':''}</dd></div>
        </dl>
        {selectedTask.description&&<p className="agenda-notes">{selectedTask.description}</p>}
        {error&&<p role="alert">{error}</p>}
        {message&&<p role="status">{message}</p>}
        <div className="slice-action-group queue-detail-actions">
          <button className="queue-quiet queue-refresh" type="button" disabled={busy||loading} onClick={()=>reload(cursor)}><OfficeIcon name="refresh"/> Perbarui detail</button>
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
      </div>
      <button className="agenda-primary" type="button" onClick={()=>setSheet(undefined)}>Tampilkan tugas</button>
    </WorkspaceDetail>}
    {sheet==='members'&&<WorkspaceDetail title="Anggota langsung" onClose={()=>setSheet(undefined)}>
      <ul className="slice-directory">{team?.entries.map(person=><li key={person.mandateId}>
        <strong className="queue-person">{person.email}</strong><small>{[roleNames[person.role],person.eventName,person.divisionName].filter(Boolean).join(' · ')}</small>
        <small>Masa akses sampai {dateTime.format(new Date(person.expiresAt))} WIB</small>
      </li>)}</ul>
      {team&&!team.entries.length&&<p className="slice-empty">Belum ada anggota aktif.</p>}
      {error&&<p role="alert">{error}</p>}
      {team?.next&&<button type="button" disabled={busy} onClick={()=>void moreMembers()}>Muat anggota lain</button>}
    </WorkspaceDetail>}
    {sheet==='new'&&<WorkspaceDetail title="Tugas baru" onClose={()=>setSheet(undefined)}>
      <form onSubmit={create}>
        <div className="agenda-fields">
          <label>Anggota penerima<select name="assignee" required defaultValue="">
            <option value="" disabled>Pilih anggota</option>
            {team?.entries.map(person=><option key={person.mandateId} value={person.mandateId}>
              {[person.email,roleNames[person.role],person.eventName,person.divisionName].filter(Boolean).join(' · ')}
            </option>)}
          </select></label>
          <label>Tenggat (waktu perangkat)<input type="datetime-local" name="dueAt" required/></label>
          <label className="agenda-span">Judul tugas<input name="title" maxLength={160} required/></label>
          <label className="agenda-span">Rincian tugas<textarea name="description" rows={3} maxLength={2000}/></label>
        </div>
        {error&&<p role="alert">{error}</p>}
        <button className="agenda-primary" disabled={busy||loading} type="submit">Simpan tugas</button>
      </form>
    </WorkspaceDetail>}
  </>
}
