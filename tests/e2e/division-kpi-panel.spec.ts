import {expect,test} from '@playwright/test'

test('selected division opens only its scoped task indicator, and office payload is rejected',async({page},info)=>{
  if(info.project.name==='mobile')await page.setViewportSize({width:320,height:720})
  await page.clock.setFixedTime(new Date('2026-12-31T18:00:00Z'))
  const base={workspaceId:'ui-division',workspaceName:'Kantor fixture',expiresAt:'2027-03-01T00:00:00Z'}
  const office={...base,id:'office',role:'owner',eventId:null,eventName:null,divisionId:null,divisionName:null}
  const division={...base,id:'division',role:'division_lead',eventId:'scoped-event',eventName:'Kegiatan fixture',
    divisionId:'scoped-division',divisionName:'Divisi fixture'}
  const incomplete={...division,id:'incomplete',divisionId:null,divisionName:null}
  await page.route('**/api/v1/auth/session',route=>route.fulfill({json:{email:'lead@example.test',
    mandates:[office,incomplete,division]}}))
  await page.route('**/api/v1/**',route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/api/v1/auth/session'||path.includes('/analytics/'))return route.fallback()
    if(/\/team\/[^/]+\/(?:tasks|members)$/.test(path))return route.fulfill({json:{entries:[],next:null}})
    return route.fulfill({status:404,json:{error:{code:'not_found'}}})
  })
  let calls=0
  const officeCalls:string[]=[]
  await page.route(url=>url.pathname.endsWith('/analytics/operational-kpis'),route=>{
    officeCalls.push(route.request().url())
    return route.fulfill({status:403})
  })
  await page.route(url=>url.pathname.endsWith('/analytics/division-operational-kpis'),route=>{
    calls++
    const url=new URL(route.request().url())
    expect(url.pathname).toBe('/api/v1/workspaces/ui-division/analytics/division-operational-kpis')
    expect(Object.fromEntries(url.searchParams)).toEqual({mandateId:'division',from:'2027-01-01',toExclusive:'2027-02-01'})
    const scope='selected_event_division_task_assignments'
    const measured={value:0,state:'observed',coverage:'all_current_matching_rows_visible_to_mandate'}
    const unavailable={value:null,state:'unavailable',coverage:'not_measured'}
    return route.fulfill({json:{
      timezone:'Asia/Jakarta',observedAt:'2026-12-31T18:00:00.000Z',from:'2027-01-01',toExclusive:'2027-02-01',
      mandateScope:calls===3?'office_workspace_with_source_permissions':scope,
      history:'not_attested_and_no_snapshot',rollup:'independent_counts_do_not_sum',
      metrics:[{id:'tasks',definition:'visible_tasks_created_now_completed_v1',source:'team_tasks',
        ...(calls===2?measured:unavailable)}],
    }})
  })
  await page.goto('/#team-office-title')
  const mandate=page.getByLabel('Mandat Team Office')
  await expect(mandate).toBeVisible()
  const panel=page.getByRole('region',{name:'Indikator tugas divisi'})
  await expect(panel).toHaveCount(0)
  await mandate.selectOption('incomplete')
  await expect(panel).toHaveCount(0)
  await mandate.selectOption('division')
  await expect(panel).toBeVisible()
  expect(calls).toBe(0)
  const open=panel.getByRole('button',{name:'Lihat indikator divisi'})
  const close=panel.getByRole('button',{name:'Tutup indikator'})
  await open.click()
  await expect(panel.getByText('Belum tersedia',{exact:true})).toBeVisible()
  await expect(panel.getByText('0',{exact:true})).toHaveCount(0)
  await expect(panel.getByText(/Hanya tugas yang terlihat pada mandat divisi aktif/)).toBeVisible()
  await close.click()
  await open.click()
  await expect(panel.getByText('0',{exact:true})).toBeVisible()
  await close.click()
  await open.click()
  await expect(panel.getByText('Indikator belum tersedia',{exact:true})).toBeVisible()
  await expect(panel.getByText('0',{exact:true})).toHaveCount(0)
  await mandate.selectOption('office')
  await expect(panel).toHaveCount(0)
  expect(officeCalls).toEqual([])
  expect(calls).toBe(3)
})
