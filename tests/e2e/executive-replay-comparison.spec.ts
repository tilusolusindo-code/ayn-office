import {expect,test} from '@playwright/test'
import {versionedGisPath,versionedGisReplayRequestId,versionedGisReplayResponse} from '../../packages/contracts/src/versioned-gis-fixture'

test.skip(process.env.VITE_AYN_V3_FIXTURES!=='true','Synthetic loopback workspace only')

test('compares confirmed same-receipt areas from the Executive Report fixture',async({page},info)=>{
  if(info.project.name==='mobile')await page.setViewportSize({width:320,height:720})
  const base=versionedGisPath('fixture-owner','fixture-office')
  const period={from:'2026-01-01',toExclusive:'2027-01-01'},processedAt='2027-01-03T03:00:00.000Z'
  const before={
    boundary:{datasetId:'fixture-boundary',boundaryVersion:'fixture-older',status:'temporary',crs:'EPSG:4326',validFrom:'2026-01-01',validUntil:null},
    total:3,mapped:2,byArea:[
      {areaId:'north',counts:{office_agenda:2,pora:0,campaign:0}},
      {areaId:'south',counts:{office_agenda:0,pora:0,campaign:0}},
    ],unmatched:{missing:1,outside:0,edge:0,overlap:0},
  }
  const release={origin:'synthetic_fixture',releaseId:'old-release',releasedOn:'2026-01-01',attribution:'Fixture boundary',usage:'fixture_only'}
  const pending=versionedGisReplayResponse.parse({requestId:'c'.repeat(64),processedAt,payload:{
    synthetic:true,kind:'recorded_activity',period,timezone:'Asia/Jakarta',definition:'fixture-activity-boundary-replay-v1',
    source:{datasetId:'fixture-history',datasetVersion:'source-v1'},factsCutoff:'2027-01-02T17:00:00.000Z',
    before,after:{...before,boundary:{...before.boundary,boundaryVersion:'fixture-newer'}},
    provenance:{before:{release,checksumSha256:'a'.repeat(64)},after:{release:{...release,releaseId:'new-release'},checksumSha256:'b'.repeat(64)}},
    addedAreaIds:[],removedAreaIds:[],changed:{movedBetweenAreas:0,gainedArea:0,lostArea:0,unmappedReasonChanged:0},
  }})
  const requestId=await versionedGisReplayRequestId('fixture-office',pending.payload)
  const receipt={...pending,requestId}
  await page.route('**/api/v1/auth/session',route=>route.fulfill({json:{email:'fixture@example.invalid',mandates:[{
    id:'fixture-owner',workspaceId:'fixture-office',workspaceName:'Kantor fixture',role:'owner',expiresAt:'2099-03-01T00:00:00Z',
    eventId:null,eventName:null,divisionId:null,divisionName:null,
  }]}}))
  let indexCalls=0,receipts=0
  await page.route(url=>url.pathname===base,route=>{
    indexCalls++
    expect(route.request().method()).toBe('GET')
    return route.fulfill({json:{synthetic:true,official:false,timezone:'Asia/Jakarta',
      boundaries:[],moreBoundaries:false,replays:[{requestId,period,processedAt}],moreReplays:false}})
  })
  await page.route(url=>url.pathname===base+'/replays/'+requestId,route=>{
    receipts++
    expect(route.request().method()).toBe('GET')
    return route.fulfill({json:receipt})
  })
  await page.goto('/#executive-report-title')
  const open=page.getByRole('button',{name:'Bandingkan rekaman GIS tersimpan',exact:true})
  await expect(open).toBeVisible()
  expect(indexCalls).toBe(0)
  await open.click()
  const panel=page.getByRole('region',{name:'Perbandingan rekaman GIS tersimpan'})
  await panel.getByRole('combobox',{name:'Rekaman acuan',exact:true}).selectOption(requestId)
  expect(receipts).toBe(0)
  await panel.getByRole('combobox',{name:'Rekaman pembanding',exact:true}).selectOption(requestId)
  await panel.getByRole('combobox',{name:'Area acuan',exact:true}).selectOption('north')
  await panel.getByRole('combobox',{name:'Area pembanding',exact:true}).selectOption('south')
  const outcomes=panel.locator('dd')
  await expect(outcomes).toHaveText(['2','0','-2'])
  await panel.getByRole('combobox',{name:'Dasar batas pembanding',exact:true}).selectOption('after')
  await panel.getByRole('combobox',{name:'Area pembanding',exact:true}).selectOption('south')
  await expect(panel.getByText('Rekaman tidak sebanding',{exact:true})).toBeVisible()
  await expect(outcomes).toHaveCount(0)
  await panel.getByText('Dasar dan cakupan acuan',{exact:true}).click()
  await expect(panel.getByRole('group',{name:'Acuan',exact:true}).getByText(/2 terpetakan dari 3 tercatat; 1 tanpa titik/)).toBeVisible()
  expect(receipts).toBe(1)
  expect(indexCalls).toBe(1)
})
