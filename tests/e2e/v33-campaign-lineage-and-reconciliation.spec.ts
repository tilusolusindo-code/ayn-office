import {expect,test} from '../support/office-test'
import {runtimeCampaignRegisterPage,runtimeCampaignReconciliationResponse,runtimeCampaignSourceLinks,runtimeCampaignAreaCoverage} from '../../packages/contracts/src/index'

const campaign='12345678-1234-4234-8234-123456789abc'
const entry='22345678-1234-4234-8234-123456789abc'
const source='32345678-1234-4234-8234-123456789abc'
const start='2026-12-12T01:00:00.000Z',end='2026-12-12T02:00:00.000Z',at='2026-12-12T01:45:00.000Z'
const from='2026-12-01',toExclusive='2027-01-01'
test('Workspace Campaign connects authorized reconciliation and entry source controls only when opened',async({page},info)=>{
  let reconciliation=0,links=0,histories=0,areas=0,poraReads=0
  await page.route(/\/api\/v1\/workspaces\/[^/]+\/v33-capabilities\?/,route=>route.fulfill({
    json:{campaign:true,campaignPlanSupersession:true,catalogGis:false,annualAgenda:false,annualCash:false},
  }))
  await page.route('**/campaigns/'+campaign+'/register?*',route=>route.fulfill({json:runtimeCampaignRegisterPage.parse({
    id:campaign,eventId:'synthetic-event',name:'Register uji',timezone:'Asia/Jakarta',next:null,
    entries:[{id:entry,title:'Agenda Lapangan',kind:'visit',status:'completed',startsAt:start,endsAt:end,version:2,
      actual:{occurredAt:at,evidenceCode:null}},
      {id:source,title:'Kegiatan tanpa tautan',kind:'activity',status:'completed',startsAt:start,endsAt:end,version:2,
        actual:{occurredAt:at,evidenceCode:null}}],
  })}))
  await page.route('**/campaigns/'+campaign+'/reconciliation?*',route=>{
    reconciliation++
    const params=new URL(route.request().url()).searchParams
    expect(params.get('from')).toBe(from)
    expect(params.get('toExclusive')).toBe(toExclusive)
    const entryId=params.get('entryId')
    if(entryId)expect(entryId).toBe(entry)
    return route.fulfill({json:runtimeCampaignReconciliationResponse.parse({
      campaignId:campaign,timezone:'Asia/Jakarta',basis:'planned_start',scope:'current_matching_register_entries',
      observedAt:'2026-12-20T06:00:00.000Z',period:{from,toExclusive},dataQuality:'classified',
      counts:{scheduled:2,open:0,completed:2,cancelled:0,inconsistent:0},
      source:entryId?{entryId,kind:'visit',state:'completed',plannedAt:start,plannedEndsAt:end,actualAt:at}:null,
    })})
  })
  await page.route('**/campaigns/'+campaign+'/area-coverage?*',route=>{
    areas++
    const params=new URL(route.request().url()).searchParams
    expect(Object.fromEntries(params)).toEqual({from,toExclusive,includePlanComparison:'yes',includeRegisterEvidence:'yes'})
    return route.fulfill({json:runtimeCampaignAreaCoverage.parse({
      campaignId:campaign,timezone:'Asia/Jakarta',basis:'completed_entries_by_planned_start',
      metric:'current_linked_campaign_activity',source:'explicit_current_office_agenda_catalog',locationCatalog:'synthetic',
      observedAt:'2026-12-20T06:00:00.000Z',period:{from,toExclusive},kind:null,state:'partially_attributable',
      completedEntries:2,attributedEntries:1,unattributedEntries:1,sharedSourceEntries:0,
      cells:[{area:'north',count:1},{area:'south',count:null}],
      plannedAreaComparison:{metric:'completed_register_entries_by_current_planned_area',status:'incomplete',
        eligiblePlanEntries:2,mappedPlanEntries:1,unmappedPlanEntries:1,sharedPlanEntries:0,
        plannedAreas:null,areasWithCompletion:null,areasWithoutCompletion:null,areas:null},
      registerEvidence:{
        plannedStart:{basis:'planned_start_wib',scheduled:2,open:0,completed:2,cancelled:0,inconsistent:0},
        actualOccurrence:{basis:'recorded_completion_actual_wib',completedEntries:1,fromPlansOutsidePeriod:1,inconsistentEntries:0},
        verifiedVisits:{basis:'no_independent_visit_evidence',entries:null},
      },
      limitations:['current_mutable_agenda_location_not_historical_proof','no_inference_from_tasks_or_pora',
        'not_verified_visits_or_electoral_metrics'],
    })})
  })
  await page.route('**/campaigns/'+campaign+'/pora-context',route=>{
    poraReads++
    expect(new URL(route.request().url()).search).toBe('')
    return route.fulfill({json:{
      campaignId:campaign,eventId:'synthetic-event',catalogId:'arena-utara',
      locationCatalog:'synthetic',source:'pora_event',scope:'current_campaign_event_context',
    }})
  })
  await page.route('**/campaigns/'+campaign+'/register/'+entry+'/links',route=>{
    links++
    return route.fulfill({json:runtimeCampaignSourceLinks.parse({
      campaignId:campaign,entryId:entry,links:[{kind:'task',id:source,provenance:'explicit_operational_association',linkedAt:at}],
    })})
  })
  await page.route('**/campaigns/'+campaign+'/register/'+entry+'/successor',route=>{
    histories++
    return route.fulfill({json:{originalEntryId:entry,successor:null}})
  })
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  if(info.project.name==='mobile')await page.getByRole('navigation',{name:'Navigasi utama mobile'}).getByRole('link',{name:'Menu'}).click()
  await page.getByRole('link',{name:'Operasi kampanye',exact:true}).first().click()
  const register=page.getByRole('region',{name:'Register kegiatan dan kunjungan',exact:true})
  await register.getByLabel('UUID kampanye').fill(campaign)
  await register.getByLabel('Mulai (WIB)').fill(from)
  await register.getByLabel('Sebelum tanggal (WIB)').fill(toExclusive)
  await register.getByRole('button',{name:'Muat register',exact:true}).click()
  await expect(register.getByRole('heading',{name:'Agenda Lapangan'})).toBeVisible()
  expect(reconciliation).toBe(0)
  expect(links).toBe(0)
  expect(histories).toBe(0)
  expect(poraReads).toBe(0)
  await register.getByText('Konteks lokasi PORA',{exact:true}).click()
  await expect(register.getByText('Arena Olahraga Utara',{exact:false})).toBeVisible()
  await expect(register.getByText('Bukan lokasi realisasi rencana.',{exact:false})).toBeVisible()
  expect(poraReads).toBe(1)
  await register.getByRole('button',{name:'Buka rekonsiliasi',exact:true}).click()
  const summary=register.getByRole('region',{name:'Rekonsiliasi register',exact:true})
  await expect(summary.locator('dd')).toHaveText(['2','0','2','0','0'])
  expect(areas).toBe(0)
  const area=summary.getByRole('region',{name:'Cakupan lokasi kegiatan',exact:true})
  await area.getByRole('button',{name:'Lihat cakupan lokasi',exact:true}).click()
  await expect(area.getByText('Cakupan lokasi belum lengkap.')).toBeVisible()
  await expect(area.getByRole('region',{name:'Status dan bukti register',exact:true}).locator('dd'))
    .toHaveText(['2','0','2','0','0','1','1','Belum diketahui'])
  await expect(area.getByText('Angkanya tidak dijumlahkan.',{exact:false})).toBeVisible()
  await expect(area.getByText('Realisasi tercatat menurut tanggal aktual',{exact:true})).toBeVisible()
  await expect(area.getByText('Kunjungan terverifikasi',{exact:true})).toBeVisible()
  await expect(area.getByText('Jumlah area rencana belum dapat dipastikan.')).toBeVisible()
  expect(areas).toBe(1)
  await register.getByRole('button',{name:'Buka sumber rekonsiliasi',exact:true}).first().click()
  const drill=register.getByRole('region',{name:'Sumber rekonsiliasi entri',exact:true}).first()
  await expect(drill.getByText('Waktu realisasi',{exact:true})).toBeVisible()
  await register.getByText('Tautan sumber',{exact:true}).first().click()
  await expect(register.getByText(source,{exact:true})).toBeVisible()
  expect(reconciliation).toBe(2)
  expect(links).toBe(1)
  await register.getByText('Riwayat penggantian',{exact:true}).first().click()
  await expect.poll(()=>histories).toBe(1)
})
