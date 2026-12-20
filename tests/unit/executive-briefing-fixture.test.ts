import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {executiveBriefingFixtureRoutes} from '../../apps/api/src/analytics/executive-briefing-fixture'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {executiveBriefingPath,executiveBriefingResponse} from '../../packages/contracts/src/executive-briefing'

import {at,env,expiresAt,openExecutiveBriefingFixture,origin,people,seedExecutiveBriefingFixture,token} from '../support/executive-briefing-fixture'
import type {Person} from '../support/executive-briefing-fixture'

let db:PGlite
const failures=()=>{throw new Error('Unavailable repository')}
function call(
  {who='owner',cookie=who,workspace='fixture-office',mandate='fixture-owner',mode='development',
    query='mandateId='+mandate,failure=false}:{
    who?:Person|null;cookie?:Person|null;workspace?:string;mandate?:string;mode?:string;query?:string;failure?:boolean;
  }={},
) {
  const runner=executiveBriefingFixtureRoutes(async who=>who&&Object.hasOwn(people,who)
    ? {subject:who,email:who+'@example.invalid',expiresAt}:undefined,
  failure?failures:()=>db,()=>at)
  const headers=new Headers()
  if(who)headers.set('Cf-Access-Jwt-Assertion',who)
  if(cookie)headers.set('Cookie',sessionCookie+'='+token(cookie))
  return runner.fetch(new Request(origin+executiveBriefingPath(workspace)+'?'+query,{headers}),{...env,APP_MODE:mode})
}
beforeAll(async()=>{
  db=new PGlite()
  await seedExecutiveBriefingFixture(db)
},25000)
afterAll(async()=>{await db?.close()})

it('counts beyond domain page caps and de-duplicates scope under restricted PostgreSQL RLS',async()=>{
  const response=await call()
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  const body=await response.text()
  expect(body).not.toMatch(/PRIVATE|fixture-assistant|agenda-0/)
  expect(executiveBriefingResponse.parse(JSON.parse(body))).toMatchObject({
    businessDate:'2026-12-20',asOf:'2026-12-19T17:00:00.000Z',
    agenda:{scheduled:34,ongoing:1},tasks:{open:24,overdue:23,submitted:1},approvals:{pendingReview:22},
  })
  expect(executiveBriefingResponse.parse(await (await call({who:'assistant',mandate:'fixture-assistant'})).json()))
    .toMatchObject({tasks:{open:24,overdue:24,submitted:1},approvals:{pendingReview:1}})
})

it('does not return aggregates without the exact supported active mandate and matching session',async()=>{
  for(const choices of [{who:'owner',cookie:'assistant'},{who:'assistant',mandate:'fixture-owner'},
    {who:'lead',mandate:'fixture-lead'},{who:'treasurer',mandate:'fixture-treasurer'},
    {who:'revoked',mandate:'fixture-revoked'},{who:'expired',mandate:'fixture-expired'},
    {workspace:'fixture-other'},{workspace:'live-office'},{mode:'production'}] as const){
    const response=await call(choices)
    expect([response.status,await response.json()]).toEqual([404,{error:{code:'not_found'}}])
  }
})

it('keeps authorized zero distinct from unavailable, invalid filters and missing identity',async()=>{
  const empty=await call({who:'other',workspace:'fixture-other',mandate:'fixture-other'})
  expect(executiveBriefingResponse.parse(await empty.json())).toMatchObject({
    agenda:{scheduled:0,ongoing:0},tasks:{open:0,overdue:0,submitted:0},approvals:{pendingReview:0},
  })
  for(const [choices,status,code] of [
    [{failure:true},503,'unavailable'],[{query:'mandateId=fixture-owner&mandateId=fixture-owner'},400,'invalid_request'],
    [{query:'mandateId=fixture-owner&asOf=2026-11-20'},400,'invalid_request'],[{cookie:null},401,'unauthorized'],
  ] as const){
    const response=await call(choices)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect([response.status,await response.json()]).toEqual([status,{error:{code}}])
  }
})

it('exposes only a strict GET path and predefined actors via the in-process Codex bridge',async()=>{
  const bridge=await openExecutiveBriefingFixture()
  try {
    const path=executiveBriefingPath('fixture-office')+'?mandateId=fixture-owner'
    expect((await bridge.request(path)).status).toBe(200)
    expect((await bridge.request(path,'other')).status).toBe(404)
    expect((await bridge.request(path,null)).status).toBe(401)
    for(const invalid of [origin+path,'//other.example.invalid'+path,path+'#test','/api/v1/team/fixture-owner/tasks'])
      await expect(bridge.request(invalid)).rejects.toThrow('Expected a synthetic briefing GET path and actor')
  } finally {
    await bridge.close()
  }
},25000)
