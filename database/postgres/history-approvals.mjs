import assert from 'node:assert/strict'

// Approval decisions have one pending version and at most one terminal event.
// Do not infer a route or decision actor if the audited chain disagrees.
export function planApprovalReplay(request, events, mandates) {
  const requester=mandates.get(request.requester_mandate_id)
  const reviewer=mandates.get(request.reviewer_mandate_id)
  assert.ok(requester&&reviewer&&requester.parent_id===reviewer.id
    &&requester.workspace_id===reviewer.workspace_id&&requester.subject!==reviewer.subject,'Invalid approval mandate route')
  const states=[...events].sort((a,b)=>Number(a.version)-Number(b.version))
  assert.ok(states.length===1||states.length===2,'Invalid approval version count')
  assert.ok(states.every(e=>e.request_id===request.id&&/^\d+$/.test(e.occurred_at)),'Invalid approval audit event')
  const [initial,decision]=states
  assert.equal(initial.version,'1','Missing approval initial version')
  assert.equal(initial.previous_status,null,'Invalid initial approval transition')
  assert.equal(initial.status,'pending','Invalid initial approval status')
  assert.equal(initial.actor_mandate_id,requester.id,'Invalid approval requester')
  assert.equal(initial.occurred_at,request.created_at,'Mismatched approval creation timestamp')
  if (decision) {
    assert.equal(decision.version,'2','Invalid approval terminal version')
    assert.equal(decision.previous_status,'pending','Invalid approval transition')
    assert.ok(['approved','rejected','withdrawn'].includes(decision.status),'Invalid approval decision')
    assert.equal(decision.actor_mandate_id,decision.status==='withdrawn'?requester.id:reviewer.id,'Invalid approval decision actor')
    assert.ok(BigInt(decision.occurred_at)>=BigInt(initial.occurred_at),'Approval precedes its creation')
    if (decision.status==='rejected') assert.ok(request.decision_note.trim(),'Missing approval rejection reason')
  } else {
    assert.equal(request.decision_note,'','Pending approval has a decision note')
  }
  const final=decision??initial
  for (const [actual,expected] of [[request.version,final.version],[request.updated_at,final.occurred_at],
    [request.status,final.status],[request.updated_by_mandate_id,final.actor_mandate_id]]) {
    assert.equal(actual,expected,'Approval final record differs from audit history')
  }
  return {
    initial:{...request,status:'pending',decision_note:'',version:initial.version,
      updated_at:initial.occurred_at,updated_by_mandate_id:initial.actor_mandate_id},
    decision:decision?{...decision,note:request.decision_note}:null,
  }
}
