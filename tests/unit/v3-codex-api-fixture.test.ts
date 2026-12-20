import {afterAll,beforeAll,expect,it} from 'vitest'
import {campaignEffectiveMandate,campaignRegisterPage,campaignRegisterPath,campaignEffectiveMandatePath,
  executiveSnapshotPath,executiveSnapshotResponse,executiveSnapshotStatus,executiveSnapshotStatusPath} from '../../packages/contracts/src/index'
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
it('never forwards other requests or browser credentials and leaves both fixtures read-only',async()=>{
  expect((await bridge.request(register,'other')).status).toBe(404)
  expect((await bridge.request(published,'lead')).status).toBe(404)
  expect((await bridge.request(mandate,null)).status).toBe(401)
  expect((await bridge.request(published,'owner','POST')).status).toBe(404)
  expect((await bridge.request('/api/v1/auth/session')).status).toBe(404)
  await expect(bridge.request('//other.example.invalid/api/v1/something')).rejects.toThrow('synthetic API path')
})
