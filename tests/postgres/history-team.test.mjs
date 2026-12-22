import assert from 'node:assert/strict'
import test from 'node:test'
import { planTeamReplay } from '../../database/postgres/history-team.mjs'

const setup=()=>{
  const task={id:'task',created_at:'10',version:'2',assignment_generation:'2',status:'assigned',
    assignee_mandate_id:'b',due_at:'90'}
  const transfers=[{task_id:'task',version:'2',assignment_generation:'2',actor_mandate_id:'owner',
    previous_assignee_id:'a',new_assignee_id:'b',previous_due_at:'80',new_due_at:'90',
    previous_status:'assigned',occurred_at:'20'}]
  const comment=(author,generation,created)=>({task_id:'task',author_mandate_id:author,
    assignment_generation:generation,created_at:created})
  const comments=[comment('owner','2','22'),comment('a','1','11')]
  const mandates=new Map([
    ['owner',{id:'owner',workspace_id:'w'}],
    ['a',{id:'a',workspace_id:'w',parent_id:'owner'}],
    ['b',{id:'b',workspace_id:'w',parent_id:'owner'}],
  ])
  return {task,transfers,comments,mandates}
}
const plan=({task,transfers,comments,mandates})=>planTeamReplay(task,transfers,comments,mandates)
test('planned replay uses assignment generations rather than incoming comment ordering',()=>{
  const input=setup()
  const result=plan(input)
  assert.equal(result.initialAssignee,'a')
  assert.equal(result.initialDue,'80')
  assert.deepEqual(result.steps,[
    ['team_task_comments',input.comments[1]],['team_task_transfers',input.transfers[0]],
    ['team_task_comments',input.comments[0]],
  ])
})
test('same timestamp at a transfer boundary is not guessed',()=>{
  const input=setup()
  input.comments[1].created_at='20'
  assert.throws(()=>plan(input),/Ambiguous team comment chronology/)
})
test('team history cannot cross workspace or be silently moved to another generation',()=>{
  const cross=setup()
  cross.mandates.get('b').workspace_id='elsewhere'
  assert.throws(()=>plan(cross),/Cross-workspace team history/)
  const wrongGeneration=setup()
  wrongGeneration.comments[0].assignment_generation='3'
  assert.throws(()=>plan(wrongGeneration),/Unrecognized comment assignment generation/)
  const wrongDue=setup()
  wrongDue.task.due_at='100'
  assert.throws(()=>plan(wrongDue),/Final due-date mismatch/)
})
