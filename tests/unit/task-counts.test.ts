import {describe,expect,it} from 'vitest'
import {taskGroups} from '../../apps/office/src/task-counts'

type Task=Parameters<typeof taskGroups>[0][number]
function task(id:string,dueAt:string,status:Task['status']='assigned'):Task {
  return {id,dueAt,status,title:id,description:'',assigneeMandateId:'synthetic',assigneeEmail:'test@example.invalid',
    version:1,allowedStatuses:[],checklist:[],canManageChecklist:false,canCheckItems:false,assignmentGeneration:1,canTransfer:false}
}

describe('taskGroups',()=>{
  const now=Date.parse('2027-03-01T16:50:00.000Z')
  const entries=[
    task('late','2027-03-01T16:49:00.000Z'),
    task('today','2027-03-01T16:59:00.000Z'),
    task('tomorrow WIB','2027-03-01T17:00:00.000Z'),
    task('done','2027-03-01T12:00:00.000Z','completed'),
  ]
  it('partitions at WIB midnight and never counts completed tasks as late',()=>{
    const result=taskGroups(entries,now)
    expect(result.groups.map(group=>group.items.map(item=>item.id))).toEqual([['late'],['today'],['tomorrow WIB'],['done']])
    expect({active:result.active,overdue:result.overdue}).toEqual({active:3,overdue:1})
  })
  it('counts only visible rows, including when a filter selects completed or no rows',()=>{
    const done=taskGroups(entries.filter(task=>task.status==='completed'),now)
    expect([done.active,done.overdue,done.groups[3].items.length]).toEqual([0,0,1])
    expect(taskGroups([],now).groups.every(group=>group.items.length===0)).toBe(true)
  })
})
