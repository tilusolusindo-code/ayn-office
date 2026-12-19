import {runRuntimeProbe} from '../api/src/runtime-probe'
import type {RuntimeProbeBindings} from '../api/src/runtime-probe'

export interface ScheduledProbeBindings extends RuntimeProbeBindings {
  AYN_PROBE_CRON_UNTIL?: string
}

const maxWindowMs = 16 * 60_000
const allowedResults = new Set(['verified','failed','assertion-failed','cleanup-failed','unavailable','not-configured'])

function safeResult(value:unknown) {
  return typeof value==='string' && allowedResults.has(value) ? value : 'unknown'
}

export function createScheduledProbe(run=runRuntimeProbe,report=console.log) {
  return async (event:{scheduledTime:number},env:ScheduledProbeBindings) => {
    const until = Number(env.AYN_PROBE_CRON_UNTIL)
    const now = Date.now()
    if (!Number.isSafeInteger(until) || now>=until || until-now>maxWindowMs ||
        event.scheduledTime<now-90_000 || event.scheduledTime>=until) return

    try {
      const response = await run(env)
      const result = await response.json() as Record<string,unknown>
      const postgres = safeResult(result.postgres)
      const storage = safeResult(result.storage)
      const code = typeof result.code==='string' && /^[A-Z0-9_]{1,40}$/.test(result.code) ? result.code : undefined
      const storageCode = typeof result.storageCode==='string' && /^(?:CONFIGURATION|UNKNOWN|(?:UPLOAD|DOWNLOAD|CLEANUP)(?:_(?:HTTP_[1-5][0-9]{2}|TIMEOUT|REDIRECT|TLS|DNS|INVOCATION|NETWORK))?)$/.test(result.storageCode)
        ? result.storageCode : undefined
      report(JSON.stringify({event:'ayn-runtime-probe',until,status:response.status,postgres,storage,code,storageCode}))
    } catch {
      report(JSON.stringify({event:'ayn-runtime-probe',until,status:502,postgres:'unknown',storage:'unknown'}))
    }
  }
}
