import type {TeamTasksPage} from '@ayn/contracts'

type Task=TeamTasksPage['entries'][number]
const supported=new Set<Task['status']>(['in_progress','submitted','completed'])

/** A display hint, never an authorization decision or automatic state change. */
export function taskNextAction(task:Pick<Task,'status'|'allowedStatuses'|'canCheckItems'|'checklist'>):string|undefined {
  if (task.status==='completed') return undefined
  if (task.status==='submitted'&&task.allowedStatuses.some(status=>status!==task.status&&supported.has(status))) {
    return 'Tinjau pengajuan tugas'
  }
  if (task.canCheckItems&&task.checklist.some(item=>!item.completed)) return 'Lengkapi checklist'
  if (task.allowedStatuses.includes('submitted')&&task.status!=='submitted') return 'Ajukan pemeriksaan'
  if (task.allowedStatuses.includes('in_progress')&&task.status!=='in_progress') return 'Mulai tugas'
  if (task.allowedStatuses.includes('completed')) return 'Tinjau pengajuan tugas'
  return undefined
}
