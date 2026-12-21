import {expect,test} from '../support/office-test'
import {annualAgendaManifestPath,annualAgendaManifestResponse} from '../../packages/contracts/src/annual-agenda-download'
import {annualAgendaRuntimeListPath,annualAgendaRuntimeListResponse} from '../../packages/contracts/src/annual-agenda-runtime'

test('final archive loads scoped provenance only on demand and distinguishes missing evidence',async({page})=>{
  const workspace='ui-visual',mandate='ui-owner',artifactId='final-proof',year=2025
  const route=annualAgendaRuntimeListPath(workspace)
  const capturedAt='2026-12-21T03:00:00.000Z',reviewRequestedAt='2026-12-21T04:00:00.000Z'
  const approvedAt='2026-12-21T04:30:00.000Z',finalizedAt='2026-12-21T05:00:00.000Z'
  const common={source:'native_office_agenda_at_capture',timezone:'Asia/Jakarta',capturedAt,closedAtCapture:true,
    monthly:[3,0,0,0,0,0,0,0,0,0,0,1],allowedActions:[]}
  await page.route('**'+route+'?*',r=>r.fulfill({json:annualAgendaRuntimeListResponse.parse({entries:[
    {...common,id:'draft',year:2024,state:'draft',finalizedAt:null},
    {...common,id:artifactId,year,state:'final',finalizedAt},
  ],hasMore:false,role:'owner'})}))
  let getCount=0
  await page.route('**'+route+'/**/manifest?*',r=>{
    const url=new URL(r.request().url())
    expect(url.pathname+url.search).toBe(annualAgendaManifestPath(workspace,artifactId,mandate))
    expect(r.request().method()).toBe('GET')
    ++getCount
    if(getCount===1)return r.fulfill({status:404,json:{error:{code:'not_found'}}})
    const manifest=annualAgendaManifestResponse.parse({
      ...Object.fromEntries(Object.entries(common).filter(([key])=>!['closedAtCapture','allowedActions'].includes(key))),
      artifactId,year,fromInclusive:'2025-01-01',toExclusive:'2026-01-01',
      definitionVersion:'agenda-scheduled-wib-start-v1',reviewRequestedAt,approvedAt,finalizedAt,
      approvedByRole:'owner',separationOfDuties:true,quarterly:[3,0,0,1],annual:4,
      sourceRecordVersions:'not_recorded',geographicBoundary:'not_applicable',kpi:'not_applicable',
      attachments:'not_included',lateDataPolicy:'final_not_recomputed',downloadAudit:'preparation_required_not_receipt',
    })
    return r.fulfill({json:getCount===3?{...manifest,artifactId:'mismatched-record',annual:4}:manifest})
  })
  await page.goto('/#executive-report-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const archive=page.getByRole('region',{name:'Arsip tahunan Agenda'})
  const draft=archive.getByRole('article',{name:/Tangkapan 2024/})
  const final=archive.getByRole('article',{name:/Tangkapan 2025/})
  const button=final.getByRole('button',{name:'Lihat sumber dan pengesahan'})
  await expect(button).toBeVisible()
  await expect(draft.getByRole('button',{name:'Lihat sumber dan pengesahan'})).toHaveCount(0)
  expect(getCount).toBe(0)
  await button.click()
  await expect(final.getByRole('alert')).toHaveText('Bukti tidak tersedia untuk arsip atau mandat ini.')
  await final.getByRole('button',{name:'Muat ulang bukti'}).click()
  const evidence=final.getByRole('region',{name:'Bukti arsip Agenda 2025'})
  await expect(evidence).toContainText('Agenda kantor saat tangkapan')
  await expect(evidence).toContainText('4 pada 2025')
  await expect(evidence).toContainText('WIB')
  await expect(evidence).toContainText('Versi tiap agenda tidak dicatat')
  await final.getByRole('button',{name:'Tutup bukti'}).click()
  await expect(button).toBeFocused()
  await expect(evidence).toHaveCount(0)
  await button.click()
  await expect(final.getByRole('alert')).toHaveText('Bukti belum bisa dimuat. Coba lagi.')
  await expect(evidence).not.toContainText('4 pada 2025')
  expect(getCount).toBe(3)
})
