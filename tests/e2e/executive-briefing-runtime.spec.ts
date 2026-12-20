import {expect,test} from '@playwright/test'
import {executiveBriefingRuntimeResponse} from '../../packages/contracts/src/index'

test('Briefing runtime uses scoped totals without treating the current action page as a total',async({page})=>{
  let attempts=0
  await page.route(/\/api\/v1\/workspaces\/[^/]+\/analytics\/briefing\?/,async route=>{
    const request=route.request()
    expect(request.method()).toBe('GET')
    expect(new URL(request.url()).searchParams.get('mandateId')).toBeTruthy()
    if(attempts++>0)return route.fulfill({status:404})
    return route.fulfill({json:executiveBriefingRuntimeResponse.parse({
      synthetic:false,timezone:'Asia/Jakarta',businessDate:'2026-12-20',asOf:'2026-12-20T04:00:00.000Z',
      agenda:{coverage:'all_current_office_overlaps',scheduled:0,ongoing:0},
      tasks:{coverage:'all_visible_assignment_rows',open:23,overdue:7,submitted:1},
      approvals:{coverage:'all_current_actionable_reviews',pendingReview:21},
    })})
  })
  await page.goto('/#executive-report-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const tasks=page.getByRole('region',{name:'Tugas tim'})
  const approvals=page.getByRole('region',{name:'Persetujuan',exact:true})
  await expect(tasks.locator('.desk-cash-ledger dd')).toHaveText(['23','7','1'])
  await expect(approvals.locator('.desk-cash-ledger dd')).toHaveText(['21'])
  await expect(tasks.getByText(/Seluruh tugas yang dapat dibaca/)).toBeVisible()
  await page.getByRole('button',{name:'Perbarui agenda dan antrean'}).click()
  await expect(tasks.getByText(/Seluruh tugas yang dapat dibaca/)).toHaveCount(0)
  await expect(approvals.getByText(/Seluruh pengajuan yang dapat Anda putuskan/)).toHaveCount(0)
  await expect(tasks.locator('.desk-cash-ledger dd').first()).not.toHaveText('23')
})
