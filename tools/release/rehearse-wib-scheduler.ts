import type {QueryClient} from '../../apps/api/src/access/postgres-delegation'
import {syntheticAgendaPipeline} from '../../apps/api/src/analytics/synthetic-agenda-pipeline'
import {parseWibRehearsalJob,wibRehearsalSchedule} from '../../apps/api/src/analytics/wib-snapshot-rehearsal'

const WIB_OFFSET_MS=7*60*60*1000
const DAY_MS=24*60*60*1000
const msToIso=(ms:number)=>new Date(ms).toISOString()
const validTime=(ms:number)=>Number.isSafeInteger(ms)&&ms>=Date.UTC(2000,0,1)&&ms<Date.UTC(2099,11,31,17)

type FixtureTarget={workspaceId:string;metricVersion:string}
type LocalSchedulerEvent={scheduledTime:number;observedAt:number}
const eventDate=(scheduledTime:number)=>msToIso(scheduledTime+WIB_OFFSET_MS).slice(0,10)

/**
 * Disposable fixture-only scheduler adapter, intentionally not imported by Workers.
 * A delayed delivery retains the original date and phase; a later WIB day is
 * never used to silently reprocess a past day. Configure targets locally, not
 * from provider payloads, HTTP, or untrusted job results.
 */
export function createFixtureWibScheduler(db:QueryClient,targets:readonly FixtureTarget[]) {
  if(targets.length<1||targets.length>100)throw new Error('Invalid fixture target count')
  const fixtureTargets=targets.map(target=>{
    const {workspaceId,metricVersion}=parseWibRehearsalJob({
      synthetic:true,workspaceId:target.workspaceId,metricVersion:target.metricVersion,
      businessDate:'2000-01-01',runAt:'2000-01-01T00:00:00.000Z',
    })
    return {workspaceId,metricVersion}
  })
  if(new Set(fixtureTargets.map(t=>t.workspaceId+'/'+t.metricVersion)).size!==fixtureTargets.length)
    throw new Error('Duplicate fixture target')

  const pipeline=syntheticAgendaPipeline(db)
  return async ({scheduledTime,observedAt}:LocalSchedulerEvent)=>{
    if(!validTime(scheduledTime)||!validTime(observedAt)||observedAt<scheduledTime)
      throw new Error('Invalid fixture event time')
    const businessDate=eventDate(scheduledTime)
    const schedule=wibRehearsalSchedule(businessDate)
    const phase=scheduledTime===schedule.analyticsAtMs?'capture':
      scheduledTime===schedule.reportAtMs?'publication':null
    if(!phase)throw new Error('Unknown fixture schedule')
    if(observedAt>=schedule.toMs+DAY_MS)
      return {synthetic:true,businessDate,phase,status:'expired',outcomes:[]} as const

    const outcomes=[]
    for(const target of fixtureTargets) {
      const job={synthetic:true,...target,businessDate,runAt:msToIso(observedAt)}
      // Only report typed outcomes. Driver errors may include SQL or values.
      const result=await (phase==='capture'?pipeline.capture(job):pipeline.executiveReport(job))
        .catch(()=>({status:'failed'} as const))
      outcomes.push({...target,...result})
    }
    return {synthetic:true,businessDate,phase,status:'processed',outcomes} as const
  }
}
