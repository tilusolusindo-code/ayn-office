import {expect,it} from 'vitest'
import {taskNextAction} from '../../apps/office/src/task-work-queue'

const task={status:'in_progress' as const,allowedStatuses:[],canCheckItems:false,
  checklist:[{id:'fixture',label:'Cek bukti',completed:false}]}

it('does not infer an action merely from status or having a checklist',()=>{
  expect(taskNextAction(task)).toBeUndefined()
  expect(taskNextAction({...task,canCheckItems:true})).toBe('Lengkapi checklist')
  expect(taskNextAction({...task,canCheckItems:true,checklist:[{...task.checklist[0]!,completed:true}]})).toBeUndefined()
})
it('reflects permitted transitions, with review and completed guards',()=>{
  expect(taskNextAction({...task,allowedStatuses:['submitted']})).toBe('Ajukan pemeriksaan')
  expect(taskNextAction({...task,status:'assigned',allowedStatuses:['in_progress']})).toBe('Mulai tugas')
  expect(taskNextAction({...task,status:'submitted',allowedStatuses:['completed']})).toBe('Tinjau pengajuan tugas')
  expect(taskNextAction({...task,status:'submitted',allowedStatuses:['in_progress']})).toBe('Tinjau pengajuan tugas')
  expect(taskNextAction({...task,status:'completed',allowedStatuses:['in_progress'],canCheckItems:true})).toBeUndefined()
})
