import type {ExecutionContext,ScheduledController} from '@cloudflare/workers-types'
import {afterEach,expect,it,vi} from 'vitest'
import probe from '../postgres/staging-storage-edge'

afterEach(()=>vi.useRealTimers())

it('runs delayed Cron delivery inside the bounded staging window only',async()=>{
  vi.useFakeTimers()
  const after=Date.parse('2026-12-19T13:24:00Z')
  const until=after+15*60_000
  const event={scheduledTime:after,cron:'* * * * *'} as ScheduledController
  const waitUntil=vi.fn<ExecutionContext['waitUntil']>()
  const context={waitUntil} as unknown as ExecutionContext
  const env={AYN_STORAGE_SMOKE_AFTER:String(after),AYN_STORAGE_SMOKE_UNTIL:String(until)}
  vi.setSystemTime(after-1)
  probe.scheduled(event,env,context)
  vi.setSystemTime(after+49_000)
  probe.scheduled(event,env,context)
  vi.setSystemTime(until)
  probe.scheduled(event,env,context)
  vi.setSystemTime(after)
  probe.scheduled(event,{...env,AYN_STORAGE_SMOKE_UNTIL:String(after+60*60_000)},context)
  expect(waitUntil).toHaveBeenCalledTimes(1)
  await waitUntil.mock.calls[0]?.[0]
})
