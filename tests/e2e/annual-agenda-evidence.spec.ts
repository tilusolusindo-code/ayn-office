import {expect,test} from '../support/office-test'
import {annualAgendaRuntimeListPath} from '../../packages/contracts/src/annual-agenda-runtime'
import {annualAgendaEvidencePath} from '../../packages/contracts/src/annual-agenda-evidence'

test('opens same-year PORA evidence only from the matching final archive',async({page},info)=>{
  if(info.project.name==='mobile')await page.setViewportSize({width:320,height:720})
  const capturedAt='2026-01-01T03:00:00.000Z',finalizedAt='2026-01-02T03:00:00.000Z'
  const path=annualAgendaEvidencePath('ui-visual','archive-2025')
  const common={year:2025,timezone:'Asia/Jakarta',source:'native_office_agenda_at_capture',capturedAt,
    closedAtCapture:true,monthly:[5,0,0,0,0,0,0,0,0,0,0,0],allowedActions:[]}
  await page.route(url=>url.pathname===annualAgendaRuntimeListPath('ui-visual'),route=>route.fulfill({json:{entries:[
    {...common,id:'archive-2025',state:'final',finalizedAt},
    {...common,id:'draft-2025',state:'draft',finalizedAt:null},
  ],hasMore:false,role:'owner'}}))
  let count=0
  await page.route(url=>url.pathname===path,route=>{
    count++
    expect(route.request().method()).toBe('GET')
    expect(Object.fromEntries(new URL(route.request().url()).searchParams)).toEqual({mandateId:'ui-owner'})
    return route.fulfill({json:{
      year:2025,timezone:'Asia/Jakarta',state:'independent_evidence_not_joint_publication',observedAt:'2026-01-03T03:00:00.000Z',
      agenda:{id:count===1?'incorrect-2025':'archive-2025',total:5,capturedAt,finalizedAt,definition:'sealed_scheduled_office_starts_wib'},
      pora:{completed:2,verifiedFinal:1,notVerified:1,finalizedAfterAgendaCapture:1,
        definition:'current_completed_starts_wib_and_verified_lpj_at_observation'},
    }})
  })
  await page.goto('/#executive-report-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const open=page.getByRole('button',{name:'Lihat bukti tahunan',exact:true})
  await expect(open).toHaveCount(1)
  expect(count).toBe(0)
  await open.click()
  await expect(page.getByText('Bukti tahunan belum tersedia',{exact:true})).toBeVisible()
  const evidence=page.getByRole('region',{name:'Bukti tahunan 2025 WIB'})
  await expect(evidence).toHaveCount(0)
  const archive=page.getByRole('article').filter({has:page.getByRole('heading',{name:'Agenda 2025 · Arsip final',exact:true})})
  await archive.getByRole('button',{name:'Coba lagi',exact:true}).click()
  await expect(evidence.locator('dd')).toHaveText(['5','2','1','1','1'])
  await expect(evidence.getByText(/bukan laporan gabungan final/)).toBeVisible()
  await page.getByRole('button',{name:'Tutup bukti tahunan',exact:true}).click()
  await expect(evidence).toHaveCount(0)
  expect(count).toBe(2)
})
