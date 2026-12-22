import type {TeamTasksPage} from '@ayn/contracts'
import {dateInput} from './agenda-period'

type Task=TeamTasksPage['entries'][number]

/** Headline and section badges must describe the exact same visible rows. */
export function taskGroups(entries:readonly Task[],now:number) {
  const today=dateInput(new Date(now))
  const groups=[
    {name:'Terlambat',items:[] as Task[]},
    {name:'Hari ini',items:[] as Task[]},
    {name:'Mendatang',items:[] as Task[]},
    {name:'Selesai',items:[] as Task[]},
  ] as const
  for (const task of entries) {
    const due=Date.parse(task.dueAt)
    const index=task.status==='completed'?3:due<now?0:dateInput(new Date(due))===today?1:2
    groups[index].items.push(task)
  }
  const overdue=groups[0].items.length
  const active=overdue+groups[1].items.length+groups[2].items.length
  return {groups,overdue,active}
}
