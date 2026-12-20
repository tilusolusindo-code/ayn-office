import {afterAll,beforeAll,expect,it} from 'vitest'
import {campaignEffectiveMandate,campaignRegisterPage,campaignRegisterPath,campaignEffectiveMandatePath,
  executiveSnapshotPath,executiveSnapshotResponse,executiveSnapshotStatus,executiveSnapshotStatusPath} from '../../packages/contracts/src/index'
import {campaignCompletionPath,campaignCompletionResult,campaignReconciliationPath,campaignReconciliationResult} from '../../packages/contracts/src/campaign-operations'
import {annualExecutiveReportPath,annualExecutiveReportResponse} from '../../packages/contracts/src/annual-executive-report'
import {campaignPlanLifecyclePath,campaignPlanLifecycleResult} from '../../packages/contracts/src/campaign-plan-lifecycle'
import {openV3CodexApiFixture} from '../support/v3-codex-api-fixture'

let bridge:Awaited<ReturnType<typeof openV3CodexApiFixture>>
const mandate=campaignEffectiveMandatePath('fixture-owner','fixture-campaign')
const register=campaignRegisterPath('fixture-owner','fixture-campaign')+'?from=2026-12-01&toExclusive=2027-01-01'
const published=executiveSnapshotPath('fixture-office')+'?date=2027-01-01&metricVersion=v1'
const pending=executiveSnapshotStatusPath('fixture-office')+'?date=2027-01-02&metricVersion=v1'
beforeAll(async()=>{bridge=await openV3CodexApiFixture()},20000)
afterAll(async()=>{await bridge?.close()})

it('exercises both Codex contracts through one isolated authorized dependency',async()=>{
  expect(campaignEffectiveMandate.parse(await (await bridge.request(mandate)).json())).toMatchObject({role:'owner',allowedActions:['read_register']})
  expect(campaignRegisterPage.parse(await (await bridge.request(register)).json()).entries.map(row=>row.id)).toEqual(['fixture-visit','fixture-activity'])
  expect(executiveSnapshotResponse.parse(await (await bridge.request(published)).json())).toMatchObject({count:1,sourceRevision:'fixture-rev-1'})
  const response=await bridge.request(pending)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(executiveSnapshotStatus.parse(await response.json())).toMatchObject({state:'waiting_for_snapshot',previousReportDate:'2027-01-01'})
})
it('never forwards arbitrary paths or exposes fixtures across sessions',async()=>{
  expect((await bridge.request(register,'other')).status).toBe(404)
  expect((await bridge.request(published,'lead')).status).toBe(404)
  expect((await bridge.request(mandate,null)).status).toBe(401)
  expect((await bridge.request(published,'owner','POST')).status).toBe(404)
  expect((await bridge.request('/api/v1/auth/session')).status).toBe(404)
  await expect(bridge.request('//other.example.invalid/api/v1/something')).rejects.toThrow('synthetic API path')
})

const report2026=annualExecutiveReportPath('fixture-office')+'?year=2026&metricVersion=v1'
it('reads Annual Report coverage without inventing yearly totals or broadening mandates',async()=>{
  const response=await bridge.request(report2026,'assistant')
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(annualExecutiveReportResponse.parse(await response.json())).toMatchObject({
    state:'incomplete',annual:{count:null,publishedDays:1,expectedDays:365},
    publications:[{businessDate:'2027-01-01',revision:'fixture-rev-1',count:1}],
  })
  expect((await bridge.request(report2026,'lead')).status).toBe(404)
  expect((await bridge.request(report2026,'other')).status).toBe(404)
})

it('completes an authorized fixture exactly once and reconciles its source',async()=>{
  const complete=campaignCompletionPath('fixture-lead','fixture-campaign')
  const payload={entryId:'fixture-visit',requestId:'fixture-bridge-retry',expectedVersion:1,
    occurredAt:'2026-12-10T03:00:00.000Z',nonPersonalEvidenceRef:null}
  expect((await bridge.request(complete,'other','POST',payload)).status).toBe(404)
  const first=await bridge.request(complete,'lead','POST',payload)
  expect(first.status).toBe(201)
  expect(campaignCompletionResult.parse(await first.json())).toMatchObject({status:'recorded',version:2})
  expect(campaignCompletionResult.parse(await (await bridge.request(complete,'lead','POST',payload)).json())).toMatchObject({status:'replayed',version:2})
  const scope=campaignReconciliationPath('fixture-owner','fixture-campaign')+'?from=2026-12-01&toExclusive=2027-01-01&entryId=fixture-visit'
  expect(campaignReconciliationResult.parse(await (await bridge.request(scope)).json())).toMatchObject({
    counts:{scheduled:2,completed:2,open:0,inconsistent:0},source:{entryId:'fixture-visit',provenance:'completion_log'},
  })
})


it('records an idempotent plan lifecycle through the same bridge without touching other fixtures',async()=>{
  const path=campaignPlanLifecyclePath('fixture-lead','fixture-campaign')
  const create={action:'create',entryId:'fixture-planned-via-bridge',requestId:'fixture-plan-create',kind:'visit',
    title:'Kunjungan rencana',startsAt:'2026-12-11T02:00:00.000Z',endsAt:'2026-12-11T03:00:00.000Z'}
  expect((await bridge.request(path,'other','POST',create)).status).toBe(404)
  const response=await bridge.request(path,'lead','POST',create)
  expect(response.status).toBe(201)
  expect(campaignPlanLifecycleResult.parse(await response.json())).toMatchObject({status:'recorded',version:1})
  const cancel={action:'cancel',entryId:create.entryId,requestId:'fixture-plan-cancel',expectedVersion:1}
  expect(campaignPlanLifecycleResult.parse(await (await bridge.request(path,'lead','POST',cancel)).json())).toMatchObject({status:'recorded',action:'cancel',version:2})
  expect(campaignPlanLifecycleResult.parse(await (await bridge.request(path,'lead','POST',cancel)).json())).toMatchObject({status:'replayed',version:2})
  expect(campaignRegisterPage.parse(await (await bridge.request(register+'&status=cancelled')).json()).entries).toMatchObject([
    {id:create.entryId,status:'cancelled',version:2},
  ])
})
