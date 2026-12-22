import assert from 'node:assert/strict'

// Synthetic rehearsal only: assigned-to-assigned transfers with no task status
// or checklist writes. Fail rather than infer missing ordering or ownership.
export function planTeamReplay(task, transfers, comments, mandates) {
  const ordered=[...transfers].sort((a,b)=>Number(a.assignment_generation)-Number(b.assignment_generation))
  const first=ordered[0]
  const initial=mandates.get(first?.previous_assignee_id??task.assignee_mandate_id)
  const steps=[]
  const timestamp=value=>{
    assert.match(String(value),/^\d+$/,'Missing team history timestamp')
    return BigInt(value)
  }
  assert.ok(initial,'Missing initial task mandate')
  assert.equal(task.status,'assigned','Task status replay not modeled')
  assert.equal(Number(task.assignment_generation),ordered.length+1,'Assignment generation gap')
  assert.equal(task.version,task.assignment_generation,'Task status or checklist replay not modeled')
  let lower=timestamp(task.created_at)
  let assignee=initial
  let due=first?.previous_due_at??task.due_at
  let replayed=0
  for (let i=0;i<=ordered.length;i++) {
    const transfer=ordered[i]
    const upper=transfer?timestamp(transfer.occurred_at):null
    if (transfer) {
      const owner=mandates.get(transfer.actor_mandate_id)
      const next=mandates.get(transfer.new_assignee_id)
      assert.equal(transfer.task_id,task.id)
      assert.equal(transfer.previous_status,'assigned','Task status replay not modeled')
      assert.equal(Number(transfer.version),i+2,'Task version gap')
      assert.equal(Number(transfer.assignment_generation),i+2,'Assignment generation gap')
      assert.equal(transfer.previous_assignee_id,assignee.id,'Assignment continuity mismatch')
      assert.equal(transfer.previous_due_at,due,'Task due-date continuity mismatch')
      assert.ok(owner&&next&&owner.workspace_id===assignee.workspace_id&&next.workspace_id===assignee.workspace_id,
        'Cross-workspace team history')
      assert.equal(assignee.parent_id,owner.id,'Unexpected current assignment parent')
      assert.equal(next.parent_id,owner.id,'Unexpected new assignment parent')
      assert.ok(upper>lower&&timestamp(transfer.new_due_at)>upper,'Ambiguous team transfer chronology')
    }
    for (const comment of comments.filter(row=>Number(row.assignment_generation)===i+1)) {
      const at=timestamp(comment.created_at)
      assert.equal(comment.task_id,task.id)
      assert.ok(at>lower&&(upper===null||at<upper),'Ambiguous team comment chronology')
      assert.ok([assignee.id,assignee.parent_id].includes(comment.author_mandate_id),'Unexpected comment actor')
      steps.push(['team_task_comments',comment])
      replayed++
    }
    if (transfer) {
      steps.push(['team_task_transfers',transfer])
      assignee=mandates.get(transfer.new_assignee_id)
      due=transfer.new_due_at
      lower=upper
    }
  }
  assert.equal(replayed,comments.length,'Unrecognized comment assignment generation')
  assert.equal(task.assignee_mandate_id,assignee.id,'Final assignment mismatch')
  assert.equal(task.due_at,due,'Final due-date mismatch')
  return {initialAssignee:initial.id,initialDue:first?.previous_due_at??task.due_at,steps}
}
