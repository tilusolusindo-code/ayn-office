import {expect,it} from 'vitest'
import {runtimeCampaignAreaCoverage} from '../../packages/contracts/src/campaign-area-coverage'

const north={area:'north',plannedEntries:2,completedEntries:1}
const south={area:'south',plannedEntries:2,completedEntries:1}
const comparison={
  metric:'completed_register_entries_by_current_planned_area',status:'known',
  eligiblePlanEntries:4,mappedPlanEntries:4,unmappedPlanEntries:0,sharedPlanEntries:0,
  plannedAreas:2,areasWithCompletion:2,areasWithoutCompletion:0,areas:[north,south],
}
const response={
  campaignId:'00000000-0000-4000-8000-000000000001',timezone:'Asia/Jakarta',
  basis:'completed_entries_by_planned_start',metric:'current_linked_campaign_activity',
  source:'explicit_current_office_agenda_catalog',locationCatalog:'synthetic',
  observedAt:'2027-01-02T00:00:00.000Z',period:{from:'2027-01-01',toExclusive:'2027-01-02'},
  kind:null,state:'current_links_complete',
  completedEntries:2,attributedEntries:2,unattributedEntries:0,sharedSourceEntries:0,
  cells:[{area:'north',count:1},{area:'south',count:1}],
  limitations:['current_mutable_agenda_location_not_historical_proof',
    'no_inference_from_tasks_or_pora','not_verified_visits_or_electoral_metrics'],
}

it('accepts known-area totals that agree, including zero in the area with no eligible plans',()=>{
  expect(runtimeCampaignAreaCoverage.safeParse({...response,plannedAreaComparison:comparison}).success).toBe(true)
  expect(runtimeCampaignAreaCoverage.safeParse({
    ...response,cells:[{area:'north',count:2},{area:'south',count:0}],
    plannedAreaComparison:{...comparison,plannedAreas:1,areasWithCompletion:1,
      areas:[{...north,plannedEntries:4,completedEntries:2}]},
  }).success).toBe(true)
})

it('rejects a location contradiction even when both views have correct aggregate totals',()=>{
  expect(runtimeCampaignAreaCoverage.safeParse({
    ...response,plannedAreaComparison:{...comparison,areasWithCompletion:1,areasWithoutCompletion:1,
      areas:[{...north,completedEntries:0},{...south,completedEntries:2}]},
  }).success).toBe(false)
})

it('preserves older responses and cohorts with no known denominator',()=>{
  expect(runtimeCampaignAreaCoverage.safeParse(response).success).toBe(true)
  expect(runtimeCampaignAreaCoverage.safeParse({
    ...response,plannedAreaComparison:{...comparison,status:'incomplete',mappedPlanEntries:2,
      unmappedPlanEntries:1,sharedPlanEntries:1,
      plannedAreas:null,areasWithCompletion:null,areasWithoutCompletion:null,areas:null},
  }).success).toBe(true)
})
