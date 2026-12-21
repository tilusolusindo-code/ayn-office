import {expect,test} from '../support/office-test'
import {annualAgendaComparisonPath} from '../../packages/contracts/src/annual-agenda-comparison'
import {annualAgendaRuntimeListPath,annualAgendaRuntimeListResponse} from '../../packages/contracts/src/annual-agenda-runtime'

test('compares selected final Agenda archives only after confirmation and rejects a mismatched pair',async({page},info)=>{
  if(info.project.name==='mobile')await page.setViewportSize({width:320,height:720})
  const list=annualAgendaRuntimeListPath('ui-visual')
  const compare=annualAgendaComparisonPath('ui-visual')
  const capturedAt='2026-12-21T03:00:00.000Z'
  const finalizedAt='2026-12-21T04:00:00.000Z'
  const months=(first:number,last:number)=>[first,0,0,0,0,0,0,0,0,0,0,last]
  const common={source:'native_office_agenda_at_capture',timezone:'Asia/Jakarta',capturedAt,
    closedAtCapture:true,state:'final',finalizedAt,allowedActions:[]} as const
  const entries=[
    {...common,id:'ref-2024',year:2024,monthly:months(4,1)},
    {...common,id:'alt-2024',year:2024,monthly:months(1,0)},
    {...common,id:'to-2025',year:2025,monthly:months(2,0)},
    {...common,id:'nonfinal-2023',year:2023,monthly:months(0,0),state:'draft',finalizedAt:null},
  ]
  let requests=0
  await page.route(url=>url.pathname===list,route=>route.fulfill({json:
    annualAgendaRuntimeListResponse.parse({entries,hasMore:false,role:'owner'}),
  }))
  await page.route(url=>url.pathname===compare,async route=>{
    requests++
    expect(route.request().method()).toBe('GET')
    expect(Object.fromEntries(new URL(route.request().url()).searchParams)).toEqual({
      mandateId:'ui-owner',fromArtifactId:'ref-2024',toArtifactId:'to-2025',
    })
    return route.fulfill({json:{
      metric:'native_office_agenda_at_capture',timezone:'Asia/Jakarta',
      from:{id:requests===1?'alt-2024':'ref-2024',year:2024,capturedAt,finalizedAt,monthly:months(4,1),total:5},
      to:{id:'to-2025',year:2025,capturedAt,finalizedAt,monthly:months(2,0),total:2},
      monthlyDelta:months(-2,-1),totalDelta:-3,
      interpretation:'difference_in_archived_agenda_counts_not_performance_or_causal_impact',
    }})
  })
  await page.goto('/#executive-report-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const panel=page.getByRole('region',{name:'Bandingkan arsip Agenda'})
  const from=panel.getByLabel('Arsip acuan')
  const to=panel.getByLabel('Arsip pembanding')
  const submit=panel.getByRole('button',{name:'Bandingkan',exact:true})
  await expect(submit).toBeDisabled()
  await expect(from.locator('option[value="nonfinal-2023"]')).toHaveCount(0)
  await from.selectOption('ref-2024')
  await expect(to.locator('option[value="alt-2024"]')).toBeDisabled()
  await to.selectOption('to-2025')
  await expect(submit).toBeEnabled()
  expect(requests).toBe(0)
  await submit.click()
  await expect(panel.getByText('Arsip belum dapat dibandingkan')).toBeVisible()
  await expect(panel.getByText('Selisih total (pembanding − acuan)')).toHaveCount(0)
  await panel.getByRole('button',{name:'Coba lagi',exact:true}).click()
  const result=panel.getByRole('region',{name:'Hasil perbandingan arsip Agenda'})
  await expect(result.locator('dd')).toHaveText(['5','2','-3','-2','0','0','0','0','0','0','0','0','0','0','-1'])
  await expect(panel.getByText(/bukan ukuran kinerja atau dampak program/)).toBeVisible()
  await to.selectOption('')
  await expect(result).toHaveCount(0)
  expect(requests).toBe(2)
})

