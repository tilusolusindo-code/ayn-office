import {expect,it} from 'vitest'
import {executiveBriefingRuntimeResponse} from '../../packages/contracts/src/executive-briefing'
import {executiveBriefingSignals} from '../../apps/office/src/executive-briefing-signals'

const input={
  synthetic:false,timezone:'Asia/Jakarta',businessDate:'2026-12-20',asOf:'2026-12-20T04:00:00.000Z',
  agenda:{coverage:'all_current_office_overlaps',scheduled:3,ongoing:1},
  tasks:{coverage:'all_visible_assignment_rows',open:23,overdue:7,submitted:1},
  approvals:{coverage:'all_current_actionable_reviews',pendingReview:21},
}

it('shows deterministic navigation prompts for scoped full totals, not automatic actions',()=>{
  const value=executiveBriefingSignals(executiveBriefingRuntimeResponse.parse(input))
  expect(value).toMatchObject({state:'ready',signals:[
    {id:'overdue',count:7,destination:'team-office-title'},
    {id:'review',count:21,destination:'approval-title'},
  ]})
  expect(JSON.stringify(value)).not.toContain('2026-12')
})

it('distinguishes unavailable from known zero without implying all work is complete',()=>{
  expect(executiveBriefingSignals(undefined)).toEqual({state:'unavailable'})
  expect(executiveBriefingSignals(executiveBriefingRuntimeResponse.parse({...input,
    tasks:{...input.tasks,overdue:0},approvals:{...input.approvals,pendingReview:0}})))
    .toEqual({state:'ready',signals:[]})
})

it('rejects a briefing anchored on a different WIB day even if UTC has not changed',()=>{
  const asOf='2026-12-20T17:00:00.000Z'
  expect(executiveBriefingRuntimeResponse.safeParse({...input,asOf}).success).toBe(false)
  expect(executiveBriefingRuntimeResponse.safeParse({...input,asOf,businessDate:'2026-12-21'}).success).toBe(true)
})
