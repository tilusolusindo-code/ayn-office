import type { WorkerBindings } from '../env'
import { POSTGRES_STAGING_ORIGIN } from '../postgres-staging-origin.ts'

const maxWindowMs=60*60*1000
const maxBuildLeadMs=24*60*60*1000

function epoch(value?:string) {
  if (!value||value.length!==20||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value)) return NaN
  const time=Date.parse(value)
  return Number.isFinite(time)&&new Date(time).toISOString()===value.slice(0,-1)+'.000Z'?time:NaN
}

function windowBounds(start?:string,end?:string) {
  const opens=epoch(start), closes=epoch(end)
  return closes>opens&&closes-opens<=maxWindowMs ? {opens,closes} : undefined
}

export function validStagingPushBuildWindow(start?:string,end?:string,now=Date.now()) {
  const window=windowBounds(start,end)
  return !!window&&window.closes>now&&window.opens<=now+maxBuildLeadMs
}

export function stagingPushUatDeadline(env:WorkerBindings,now=Date.now()):number|undefined {
  if (env.APP_MODE!=='development'||env.AYN_PUSH_UAT_ORIGIN!==POSTGRES_STAGING_ORIGIN) return undefined
  const window=windowBounds(env.AYN_PUSH_UAT_START_AT,env.AYN_PUSH_UAT_END_AT)
  return window&&window.opens<=now&&now<window.closes ? window.closes : undefined
}
