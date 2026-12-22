import assert from 'node:assert/strict'

export function planBudgetReplay(line, events, mandates) {
  const states=[...events].sort((a,b)=>Number(a.version)-Number(b.version))
  assert.ok(states.length===1||states.length===2,'Invalid budget history length')
  assert.ok(states.every(e=>e.workspace_id===line.workspace_id&&e.line_id===line.id
    &&/^\d+$/.test(e.occurred_at)),'Invalid budget audit event')
  const [initial,decision]=states
  const submitter=mandates.get(line.submitted_by)
  assert.ok(submitter&&submitter.workspace_id===line.workspace_id,'Invalid budget submitter scope')
  assert.equal(initial.version,'1','Missing initial budget version')
  assert.equal(initial.status,'pending','Budget history did not begin pending')
  assert.equal(initial.actor_mandate_id,submitter.id,'Invalid budget submitter')
  if (decision) {
    assert.equal(decision.version,'2','Invalid terminal budget version')
    assert.ok(['approved','rejected'].includes(decision.status),'Invalid budget decision')
    assert.ok(BigInt(decision.occurred_at)>=BigInt(initial.occurred_at),'Budget decision precedes submission')
    const actor=mandates.get(decision.actor_mandate_id)
    assert.ok(actor&&actor.workspace_id===line.workspace_id&&actor.subject!==submitter.subject,'Invalid budget reviewer')
    if (decision.status==='rejected') assert.ok(decision.note.trim(),'Missing budget rejection reason')
  }
  const last=decision??initial
  for (const [actual,expected] of [[line.version,last.version],[line.updated_at,last.occurred_at],
    [line.status,last.status],[line.note,last.note],[line.updated_by,last.actor_mandate_id]]) {
    assert.equal(actual,expected,'Budget final record differs from audit history')
  }
  return { initial:{...line,status:initial.status,note:initial.note,version:initial.version,
    updated_by:initial.actor_mandate_id,updated_at:initial.occurred_at},decision }
}
