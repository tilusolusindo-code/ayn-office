import {expect,test} from '../support/office-test'

test('shows scoped KPI period, measured zero and unavailable counts only when opened',async({page},info)=>{
  if(info.project.name==='mobile')await page.setViewportSize({width:320,height:720})
  let requests=0
  await page.route(url=>url.pathname==='/api/v1/workspaces/ui-visual/analytics/operational-kpis',route=>{
    requests++
    const params=new URL(route.request().url()).searchParams
    expect(params.get('mandateId')).toBe('ui-owner')
    expect(params.get('from')).toBe('2026-12-20')
    expect(params.get('toExclusive')).toBe('2026-12-21')
    const none={value:null,state:'unavailable',coverage:'not_measured'}
    return route.fulfill({json:{
      timezone:'Asia/Jakarta',observedAt:'2026-12-19T17:00:00.000Z',from:'2026-12-20',toExclusive:'2026-12-21',
      mandateScope:'office_workspace_with_source_permissions',history:'not_attested_and_no_snapshot',
      rollup:'independent_counts_do_not_sum',
      metrics:[
        {id:'agenda',definition:'scheduled_office_agenda_starts_v1',source:'agenda_entries',value:0,
          state:'observed',coverage:'all_current_matching_rows_visible_to_mandate'},
        {id:'tasks',definition:'visible_tasks_created_now_completed_v1',source:'team_tasks',...none},
        {id:'pora',definition:'completed_pora_event_starts_v1',source:'pora_events',...none},
        {id:'campaign',definition:'campaign_completions_by_occurrence_v1',source:'campaign_register_audit',...none},
        {id:'finance',definition:'organization_office_posted_rows_by_posting_date_v1',source:'finance_posted_entries',
          value:null,state:'restricted',coverage:'not_measured'},
        {id:'secretariat',definition:'registered_letter_rows_by_letter_date_v1',source:'secretariat_letters',...none},
      ],
    }})
  })
  await page.goto('/#executive-report-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const panel=page.getByRole('region',{name:'Indikator operasional'})
  await expect(panel).toBeVisible()
  await page.getByLabel('Tanggal laporan agenda').fill('2026-12-20')
  expect(requests).toBe(0)
  await panel.getByRole('button',{name:'Lihat indikator operasional'}).click()
  await expect(panel.getByText(/Periode WIB: 2026-12-20 sampai sebelum 2026-12-21/)).toBeVisible()
  await expect(panel.getByText('0',{exact:true})).toHaveCount(1)
  await expect(panel.getByText('Belum tersedia',{exact:true})).toHaveCount(4)
  await expect(panel.getByText('Tidak dicakup mandat',{exact:true})).toBeVisible()
  await expect(panel.getByText(/bukan snapshot historis/)).toBeVisible()
  await panel.getByRole('button',{name:'Tutup indikator'}).click()
  await expect(panel.getByText(/Periode WIB/)).toHaveCount(0)
  expect(requests).toBe(1)
})
