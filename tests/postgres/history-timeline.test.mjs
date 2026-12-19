import assert from 'node:assert/strict'
import test from 'node:test'
import { chronologicalHistory } from '../../database/postgres/history-timeline.mjs'
import { auditHistoryInventory } from '../../database/postgres/history-inventory.mjs'

test('late finance must replay after LPJ finalization; integer timestamps sort without precision loss',()=>{
  const base={workspace:'synthetic',eventId:'event-a'}
  const steps=[
    {...base,at:'9007199254740993',kind:'finance-transition',entryId:'expense'},
    {...base,at:'9007199254740992',kind:'report-final'},
    {...base,at:'9007199254740991',kind:'finance-proof',entryId:'expense'},
  ]
  assert.deepEqual(chronologicalHistory(steps).map(x=>x.kind),['finance-proof','report-final','finance-transition'])
  assert.equal(steps[0].at,'9007199254740993')
})

test('ambiguous same-event finance/report and same-entry proof/decision order is rejected',()=>{
  const item={workspace:'synthetic',eventId:'a',at:'7'}
  const decision={...item,kind:'finance-transition',entryId:'expense'}
  assert.throws(()=>chronologicalHistory([{...item,kind:'report-final'},decision]),/Ambiguous audit chronology/)
  assert.throws(()=>chronologicalHistory([{...decision,kind:'finance-proof'},decision]),/Ambiguous audit chronology/)
})

test('equal seconds on unrelated events or workspaces do not imply conflict',()=>{
  const item={workspace:'synthetic',eventId:'a',at:'7',kind:'report-final'}
  assert.equal(chronologicalHistory([item,{...item,eventId:'b'},{...item,workspace:'synthetic-other'}]).length,3)
  assert.throws(()=>chronologicalHistory([{...item,at:''}]),/Missing historical timestamp/)
})

test('incomplete or unknown schemas cannot be reported as verified',()=>{
  assert.throws(()=>auditHistoryInventory(['workspaces','extra_history'],['workspaces'],{workspaces:1}),/Schema table inventory changed/)
  assert.throws(()=>auditHistoryInventory([],[],{}),/Schema table inventory changed/)
})
