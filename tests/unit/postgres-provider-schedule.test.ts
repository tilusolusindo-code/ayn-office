import type {ExecutionContext,ScheduledController} from '@cloudflare/workers-types'
import {expect,it,vi} from 'vitest'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import {POSTGRES_STAGING_ORIGIN} from '../../apps/api/src/postgres-staging-origin'
import type {PostgresStagingBindings} from '../../apps/api/src/postgres-staging'
import type {openHyperdrivePostgres} from '../../apps/api/src/postgres/client'
import type {QueryClient} from '../../apps/api/src/access/postgres-delegation'

const env={
  APP_MODE:'development',
  AYN_HYPERDRIVE:{connectionString:'postgres://api.invalid'},
} satisfies PostgresStagingBindings

function harness(claimable=0) {
  const clients: {connectionString:string; queries:string[]; close: ReturnType<typeof vi.fn>}[]=[]
  const connect:typeof openHyperdrivePostgres=({connectionString})=>{
    const queries:string[]=[]
    const close=vi.fn(async()=>{})
    clients.push({connectionString,queries,close})
    const query:QueryClient['query']=async<Row>(sql:string)=>{
      queries.push(sql)
      if(sql.includes('RETURNING remote_id')&&claimable-->0) return {rows:[{remote_id:'synthetic'} as Row]}
      return {rows:[]}
    }
    return {query,close,transaction:async operation=>operation({query})}
  }
  const network=vi.fn<typeof fetch>(async()=>{throw new Error('External network not permitted in tests')})
  async function schedule(bindings:PostgresStagingBindings) {
    const waitUntil=vi.fn<ExecutionContext['waitUntil']>()
    const ctx={waitUntil} as unknown as ExecutionContext
    createPostgresStaging(undefined,connect,network).scheduled(
      {scheduledTime:Date.now(),cron:'*/10 * * * *'} as ScheduledController,
      bindings,ctx)
    await Promise.all(waitUntil.mock.calls.map(([work])=>work))
  }
  return {clients,network,schedule}
}

const google={
  ENABLE_POSTGRES_STAGING_GOOGLE:'true',
  GOOGLE_REDIRECT_URI:new URL('/',POSTGRES_STAGING_ORIGIN).href,
  GOOGLE_ALLOWED_CALENDAR_ID:'ayn-uat@group.calendar.google.com',
  GOOGLE_CLIENT_ID:'synthetic-client',
  GOOGLE_CLIENT_SECRET:'synthetic-secret',
  GOOGLE_TOKEN_KEY:'A'.repeat(43),
}

it('never starts Google work by default or with a foreign callback or missing settings',async()=>{
  for(const config of [
    {...google,ENABLE_POSTGRES_STAGING_GOOGLE:'false'},
    {...google,GOOGLE_REDIRECT_URI:'https://foreign.invalid/'},
    {...google,GOOGLE_CLIENT_SECRET:undefined},
    {...google,GOOGLE_ALLOWED_CALENDAR_ID:undefined},
  ]) {
    const {schedule,clients,network}=harness()
    await schedule({...env,...config})
    expect(clients).toHaveLength(1)
    expect(clients[0]?.queries.every(sql=>sql.includes('team_task_notifications'))).toBe(true)
    expect(clients[0]?.close).toHaveBeenCalledOnce()
    expect(network).not.toHaveBeenCalled()
  }
})

it('uses the PostgreSQL outbox on explicit opt-in and bounds each Google batch to four jobs',async()=>{
  const {schedule,clients,network}=harness(7)
  await schedule({...env,...google})
  expect(clients).toHaveLength(2)
  expect(clients[1]?.connectionString).toBe(env.AYN_HYPERDRIVE.connectionString)
  const claims=clients[1]?.queries.filter(sql=>sql.includes('RETURNING remote_id'))??[]
  expect(claims).toHaveLength(4)
  expect(claims.every(sql=>sql.includes('FOR UPDATE OF s SKIP LOCKED'))).toBe(true)
  expect(clients[1]?.close).toHaveBeenCalledOnce()
  expect(network).not.toHaveBeenCalled()
})

it('never opens the Push queue with the HTTP connection and preserves dry-run isolation',async()=>{
  const push={ENABLE_DEMO:'true',ENABLE_PUSH_SIMULATION:'true'}
  const same=harness()
  await same.schedule({...env,...push,AYN_PUSH_HYPERDRIVE:env.AYN_HYPERDRIVE})
  expect(same.clients).toHaveLength(1)
  const isolated=harness()
  await isolated.schedule({...env,...push,AYN_PUSH_HYPERDRIVE:{connectionString:'postgres://runner.invalid'}})
  expect(isolated.clients).toHaveLength(2)
  expect(isolated.clients[1]?.connectionString).toBe('postgres://runner.invalid')
  expect(isolated.clients[1]?.queries.some(sql=>sql.includes('push_demo_deliveries'))).toBe(true)
  expect(isolated.clients[1]?.close).toHaveBeenCalledOnce()
  expect(isolated.network).not.toHaveBeenCalled()
})

it('opens no browser-Push runner with a missing or closed staging UAT window',async()=>{
  const now=Date.now()
  const utc=(time:number)=>new Date(time).toISOString().replace(/\.\d+Z$/,'Z')
  const push={...env,ENABLE_DEMO:'true',ENABLE_PUSH_SIMULATION:'true',ENABLE_WEB_PUSH_TRANSPORT:'true',
    AYN_PUSH_HYPERDRIVE:{connectionString:'postgres://runner.invalid'},
    AYN_PUSH_UAT_ORIGIN:POSTGRES_STAGING_ORIGIN,AYN_PUSH_UAT_START_AT:utc(now-60_000)}
  for(const config of [push,{...push,AYN_PUSH_UAT_END_AT:utc(now-1000)}]) {
    const {schedule,clients,network}=harness()
    await schedule(config)
    expect(clients).toHaveLength(1)
    expect(network).not.toHaveBeenCalled()
  }
  const open=harness()
  await open.schedule({...push,AYN_PUSH_UAT_END_AT:utc(now+600_000)})
  expect(open.clients).toHaveLength(2)
  expect(open.clients[1]?.connectionString).toBe('postgres://runner.invalid')
  expect(open.clients[1]?.close).toHaveBeenCalledOnce()
  expect(open.network).not.toHaveBeenCalled()
})
