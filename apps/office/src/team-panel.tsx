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
import type { ChecklistMutation } from './team-checklist'

type Task = TeamTasksPage['entries'][number]
const labels = { assigned: 'Ditugaskan', in_progress: 'Dikerjakan', submitted: 'Menunggu pemeriksaan', completed: 'Selesai' }
const managerRoles = new Set(['owner', 'assistant', 'event_lead', 'division_lead'])
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export function TeamPanel({ mandates,active }: { mandates: AccessMandate[];active:boolean }) {
  const [selected, setSelected] = useState('')
  const mandate = mandates.find(({ id }) => id === selected) ?? mandates[0]
  if (!mandate) return null

  return (
    <section className="agenda-panel" aria-labelledby="team-office-title">
      <div className="agenda-heading">
        <h2 id="team-office-title">Tugas</h2>
      </div>
      {active && (
        <div className="mt-4">
          <label>Mandat Team Office
            <select value={mandate.id} onChange={(event) => setSelected(event.target.value)}>
              {mandates.map((item) => <option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
            </select>
          </label>
          <TeamWorkspace key={mandate.id} mandate={mandate} />
        </div>
      )}
    </section>
  )
}

function TeamWorkspace({ mandate }: { mandate: AccessMandate }) {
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
        if (directory) setTeam(teamMembersPage.parse(people))
      } catch {
        if (!controller.signal.aborted) {
          setTasks(undefined)
          setTeam(undefined)
          setError('Data Team Office belum dapat dimuat. Periksa sesi dan coba lagi.')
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
      setError('Halaman anggota belum dapat dimuat.')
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
    .sort((a,b)=>Number(a.status==='completed')-Number(b.status==='completed')||a.dueAt.localeCompare(b.dueAt))

  return (
    <>
      {loading && <p className="agenda-caption" role="status">Memuat Team Office…</p>}
      {error && <p className="agenda-caption" role="alert">{error}</p>}
      {message && <p className="agenda-caption" role="status">{message}</p>}
      <section className="mandate-panel" aria-labelledby="team-tasks">
        <div className="agenda-heading">
          <h3 id="team-tasks">Daftar penugasan</h3>
          <button type="button" disabled={busy || loading} onClick={() => reload()}>Perbarui tugas</button>
        </div>
        <div className="workspace-filters">
          <label>Penugasan<select value={view} onChange={event=>setView(event.target.value as typeof view)}>
            <option value="all">Semua tugas</option><option value="mine">Tugas saya</option>
            {manager&&<option value="team">Tugas tim</option>}
          </select></label>
          <label>Status<select value={statusFilter} onChange={event=>setStatusFilter(event.target.value)}>
            <option value="all">Semua status</option>
            {Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}
          </select></label>
          <label>Cari tugas<input type="search" value={search} placeholder="Judul atau penanggung jawab"
            onChange={event=>setSearch(event.target.value)}/></label>
        </div>
        {tasks && !loading && (visibleTasks.length ? (
          <ul className="agenda-list mt-3">
            {visibleTasks.map((task) => (
              <li className="agenda-item" key={task.id}>
                <div>
                  <h4>{task.title}</h4>
                  <p><span className="workspace-status" data-status={task.status}>{labels[task.status]}</span> {task.assigneeEmail}{task.assignmentGeneration > 1 ? ` · Dialihkan ${task.assignmentGeneration - 1} kali` : ''}</p>
                  <p>Tenggat <time dateTime={task.dueAt}>{dateTime.format(new Date(task.dueAt))}</time></p>
                  {task.description && <p className="agenda-notes">{task.description}</p>}
                  <TaskChecklist task={task} busy={busy} mutate={(mutation) => void updateChecklist(task, mutation)} />
                  <TaskComments key={task.assignmentGeneration} taskPath={base + '/tasks/' + task.id} taskTitle={task.title}
                    assignmentGeneration={task.assignmentGeneration} />
                  <TaskAttachments key={'attachments-' + task.assignmentGeneration} taskPath={base + '/tasks/' + task.id}
                    taskTitle={task.title} assignmentGeneration={task.assignmentGeneration} />
                  {task.canTransfer && <TaskTransfer task={task} taskPath={base + '/tasks/' + task.id} busy={busy}
                    onResult={(saved) => {
                      setMessage(saved ? 'Tugas dialihkan.' : '')
                      reload(cursor)
                      if (!saved) setError('Pengalihan atau akses telah berubah. Periksa daftar tugas terbaru.')
                    }} /> }
                </div>
                <div className="agenda-actions">
                  {task.allowedStatuses.map((status) => (
                    <button type="button" key={status} disabled={busy} onClick={() => void transition(task, status)}>
                      {status === 'submitted' ? 'Ajukan pemeriksaan' : status === 'completed' ? 'Setujui tugas'
                        : task.status === 'submitted' ? 'Kembalikan tugas' : 'Mulai tugas'}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="workspace-empty">{tasks.entries.length?'Tidak ada tugas yang cocok pada halaman ini.':'Belum ada tugas pada mandat ini.'}</p>)}
        {tasks?.next && <button type="button" disabled={busy || loading} onClick={() => reload(tasks.next)}>Halaman tugas berikutnya</button>}
      </section>
      {manager && team && (
        <section className="mandate-panel" aria-labelledby="team-directory">
          <h3 id="team-directory">Direktori anggota langsung</h3>
          <ul className="agenda-list mt-3">
            {team.entries.map((person) => (
              <li className="agenda-item" key={person.mandateId}>
                <div>
                  <h4>{person.email}</h4>
                  <p>{[roleNames[person.role], person.eventName, person.divisionName].filter(Boolean).join(' · ')}</p>
                  <p>Masa akses sampai {dateTime.format(new Date(person.expiresAt))}</p>
                </div>
              </li>
            ))}
          </ul>
          {!team.entries.length && <p>Belum ada anggota aktif di bawah mandat ini.</p>}
          {team.next && <button type="button" disabled={busy || loading} onClick={() => void moreMembers()}>Muat anggota lain</button>}
          {team.entries.length > 0 && (
            <form className="agenda-editor" onSubmit={create}>
              <h3>Buat penugasan</h3>
              <div className="agenda-fields">
                <label>Anggota penerima
                  <select name="assignee" required defaultValue="">
                    <option value="" disabled>Pilih anggota</option>
                    {team.entries.map((person) => (
                      <option key={person.mandateId} value={person.mandateId}>
                        {[person.email, roleNames[person.role], person.eventName, person.divisionName].filter(Boolean).join(' · ')}
                      </option>
                    ))}
                  </select>
                </label>
                <label>Tenggat (waktu perangkat)<input type="datetime-local" name="dueAt" required /></label>
                <label className="agenda-span">Judul tugas<input name="title" maxLength={160} required /></label>
                <label className="agenda-span">Rincian tugas<textarea name="description" rows={2} maxLength={2000} /></label>
              </div>
              <button className="agenda-primary" disabled={busy || loading} type="submit">Simpan tugas</button>
            </form>
          )}
        </section>
      )}
    </>
  )
}
