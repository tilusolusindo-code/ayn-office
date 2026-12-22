import { teamChecklistCreate, teamChecklistMaxItems } from '@ayn/contracts'
import type { TeamChecklistChange, TeamChecklistCreate, TeamTasksPage } from '@ayn/contracts'
import type { FormEvent } from 'react'

type Task = TeamTasksPage['entries'][number]
export type ChecklistMutation = { input: TeamChecklistCreate } | { itemId: string; input: TeamChecklistChange }

export function TaskChecklist({ task, busy, mutate }: {
  task: Task; busy: boolean; mutate: (mutation: ChecklistMutation) => void
}) {
  const completed = task.checklist.filter((item) => item.completed).length
  if (!task.checklist.length && !task.canManageChecklist) return null

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !task.canManageChecklist) return
    const result = teamChecklistCreate.safeParse({
      id: crypto.randomUUID(), label: new FormData(event.currentTarget).get('label'), version: task.version,
    })
    if (result.success) mutate({ input: result.data })
  }

  return (
    <section className="mt-3 border-t border-office-line pt-3 desk-task-section" aria-label="Checklist tugas">
      <h5 className="text-sm font-semibold">Checklist · {completed}/{task.checklist.length} selesai</h5>
      {task.checklist.length > 0 && (
        <ul className="mt-2 grid gap-2">
          {task.checklist.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2">
              <span className={item.completed ? 'line-through text-office-muted' : 'text-charcoal'}>
                {item.completed ? '✓ ' : '○ '}{item.label}
              </span>
              {task.canCheckItems && (
                <button type="button" disabled={busy} aria-label={(item.completed ? 'Buka kembali ' : 'Centang ') + item.label}
                  onClick={() => mutate({ itemId: item.id, input: { version: task.version, action: item.completed ? 'reopen' : 'complete' } })}>
                  {item.completed ? 'Buka kembali' : 'Centang'}
                </button>
              )}
              {task.canManageChecklist && (
                <button type="button" disabled={busy} aria-label={'Hapus ' + item.label}
                  onClick={() => mutate({ itemId: item.id, input: { version: task.version, action: 'remove' } })}>Hapus</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {task.canCheckItems && completed < task.checklist.length && <p>Selesaikan semua checklist sebelum mengajukan pemeriksaan.</p>}
      {task.canManageChecklist && task.checklist.length < teamChecklistMaxItems && (
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={add}>
          <label className="min-w-0 flex-1">Item checklist baru
            <input name="label" required maxLength={160} pattern=".*\S.*" disabled={busy} />
          </label>
          <button type="submit" disabled={busy}>Tambah item</button>
        </form>
      )}
      {task.canManageChecklist && task.checklist.length === teamChecklistMaxItems && <p>Batas {teamChecklistMaxItems} item tercapai.</p>}
    </section>
  )
}
