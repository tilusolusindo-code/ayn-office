import assert from 'node:assert/strict'
import test from 'node:test'
import { planBudgetReplay } from '../../database/postgres/history-budget.mjs'

const setup=()=>{
  const line={id:'budget',workspace_id:'one',submitted_by:'pa',updated_by:'owner',updated_at:'103',
    status:'approved',note:'Synthetic approval',version:'2'}
  const events=[
    {line_id:'budget',workspace_id:'one',version:'2',actor_mandate_id:'owner',status:'approved',note:line.note,occurred_at:'103'},
    {line_id:'budget',workspace_id:'one',version:'1',actor_mandate_id:'pa',status:'pending',note:'',occurred_at:'102'},
  ]
  const mandates=new Map([
    ['pa',{id:'pa',subject:'p',workspace_id:'one'}],
    ['owner',{id:'owner',subject:'o',workspace_id:'one'}],
  ])
  return {line,events,mandates}
}
const plan=({line,events,mandates})=>planBudgetReplay(line,events,mandates)
test('budget import starts pending and preserves the decision actor, note and timestamp',()=>{
  const input=setup()
  const {initial,decision}=plan(input)
  assert.equal(initial.status,'pending')
  assert.equal(initial.updated_by,'pa')
  assert.equal(initial.updated_at,'102')
  assert.deepEqual(decision,input.events[0])
})
test('reject self-review, scope mismatch and audit divergence',()=>{
  const self=setup()
  self.mandates.get('owner').subject='p'
  assert.throws(()=>plan(self),/Invalid budget reviewer/)
  const cross=setup()
  cross.mandates.get('owner').workspace_id='two'
  assert.throws(()=>plan(cross),/Invalid budget reviewer/)
  const time=setup()
  time.events[0].occurred_at='101'
  assert.throws(()=>plan(time),/Budget decision precedes submission/)
  const mismatch=setup()
  mismatch.line.note='Not in history'
  assert.throws(()=>plan(mismatch),/Budget final record differs/)
})
