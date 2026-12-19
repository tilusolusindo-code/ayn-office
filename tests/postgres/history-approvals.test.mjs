import assert from 'node:assert/strict'
import test from 'node:test'
import { planApprovalReplay } from '../../database/postgres/history-approvals.mjs'

const setup=(status='rejected')=>{
  const mandates=new Map([
    ['owner',{id:'owner',subject:'one',workspace_id:'w'}],
    ['pa',{id:'pa',subject:'two',workspace_id:'w',parent_id:'owner'}],
  ])
  const by=status==='withdrawn'?'pa':'owner'
  const note=status==='rejected'?'Synthetic rejection':''
  const request={id:'test',requester_mandate_id:'pa',reviewer_mandate_id:'owner',updated_by_mandate_id:by,
    status,decision_note:note,created_at:'101',updated_at:'103',version:'2'}
  const events=[
    {request_id:'test',version:'2',status,previous_status:'pending',occurred_at:'103',actor_mandate_id:by},
    {request_id:'test',version:'1',status:'pending',previous_status:null,occurred_at:'101',actor_mandate_id:'pa'},
  ]
  return {request,events,mandates}
}
const plan=({request,events,mandates})=>planApprovalReplay(request,events,mandates)
test('approved, rejected and withdrawn replay from their initial registration',()=>{
  for (const state of ['approved','rejected','withdrawn']) {
    const data=setup(state)
    const {initial,decision}=plan(data)
    assert.equal(initial.status,'pending')
    assert.equal(initial.updated_at,'101')
    assert.equal(decision.status,state)
    assert.equal(decision.note,data.request.decision_note)
  }
})
test('self-review, wrong reviewer and cross-workspace routes are rejected',()=>{
  const same=setup()
  same.mandates.get('pa').subject='one'
  assert.throws(()=>plan(same),/Invalid approval mandate route/)
  const cross=setup()
  cross.mandates.get('owner').workspace_id='other'
  assert.throws(()=>plan(cross),/Invalid approval mandate route/)
  const wrong=setup()
  wrong.events[0].actor_mandate_id='pa'
  assert.throws(()=>plan(wrong),/Invalid approval decision actor/)
})
test('reject unordered chronology, version gaps, and differing final records',()=>{
  const time=setup()
  time.events[0].occurred_at='100'
  assert.throws(()=>plan(time),/Approval precedes its creation/)
  const gap=setup()
  gap.events[0].version='3'
  assert.throws(()=>plan(gap),/Invalid approval terminal version/)
  const mismatch=setup()
  mismatch.request.status='withdrawn'
  assert.throws(()=>plan(mismatch),/Approval final record differs/)
})
