import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {createWibSnapshotRehearsal,wibRehearsalSchedule} from '../../apps/api/src/analytics/wib-snapshot-rehearsal'

let db:PGlite
let rehearsal:ReturnType<typeof createWibSnapshotRehearsal>
const iso=(n:number)=>new Date(n).toISOString()
const make=(workspaceId:string,businessDate='2027-01-01',metricVersion='v1')=>{
  const clock=wibRehearsalSchedule(businessDate)
  const schedule={synthetic:true,workspaceId,businessDate,metricVersion}
  const capture={...schedule,runAt:iso(clock.analyticsAtMs)}
  const report={...schedule,runAt:iso(clock.reportAtMs)}
  const source={workspaceId,metric:'active_office_agenda_starts',sourceRevision:'fixture-source-1',count:2,
    windowFrom:iso(clock.fromMs),windowToExclusive:iso(clock.toMs),completedThrough:iso(clock.toMs)}
  return {clock,capture,report,source}
}
beforeAll(async()=>{
  db=new PGlite()
  await db.exec(await readFile(new URL('../fixtures/wib-analytics-rehearsal.sql',import.meta.url),'utf8'))
  await db.exec('SET ROLE ayn_analytics_rehearsal_writer')
  rehearsal=createWibSnapshotRehearsal(db)
},20000)
afterAll(()=>db?.close())

it('uses the correct WIB date and UTC thresholds at year and leap-day boundaries',async()=>{
  const {clock,capture,report,source}=make('fixture-clock')
  expect(iso(clock.fromMs)).toBe('2026-12-30T17:00:00.000Z')
  expect(iso(clock.toMs)).toBe('2026-12-31T17:00:00.000Z')
  expect(capture.runAt).toBe('2026-12-31T20:00:00.000Z')
  expect(report.runAt).toBe('2026-12-31T23:00:00.000Z')
  expect(iso(wibRehearsalSchedule('2028-03-01').fromMs)).toBe('2028-02-28T17:00:00.000Z')
  expect(await rehearsal.capture({...capture,runAt:iso(clock.analyticsAtMs-1)},source)).toEqual({status:'not_due'})
  expect(await rehearsal.publish({...report,runAt:iso(clock.reportAtMs-1)})).toEqual({status:'not_due'})
})

it('waits for complete source coverage and validates the fixture period and workspace by exact match',async()=>{
  const {clock,capture,report,source}=make('fixture-coverage')
  expect(await rehearsal.capture(capture,null)).toEqual({status:'waiting_for_source'})
  expect(await rehearsal.capture(capture,{...source,completedThrough:iso(clock.toMs-1)})).toEqual({status:'waiting_for_source'})
  await expect(rehearsal.capture(capture,{...source,completedThrough:iso(clock.analyticsAtMs+1)})).rejects.toThrow('Future source coverage')
  await expect(rehearsal.capture(capture,{...source,workspaceId:'fixture-other'})).rejects.toThrow('Source scope or period mismatch')
  await expect(rehearsal.capture(capture,{...source,windowFrom:iso(clock.fromMs-1)})).rejects.toThrow('Source scope or period mismatch')
  expect(await rehearsal.publish(report)).toEqual({status:'waiting_for_snapshot',businessDate:'2027-01-01',previousReportDate:null})
  expect(await rehearsal.capture({...capture,runAt:iso(clock.reportAtMs+600_000)},{...source,count:0})).toMatchObject({status:'captured'})
  expect(await rehearsal.publish(report)).toMatchObject({status:'waiting_for_snapshot'})
  expect(await rehearsal.publish({...report,runAt:iso(clock.reportAtMs+600_000)})).toMatchObject({status:'published'})
})

it('completes replay once, rejects changes to late source and preserves immutable stored rows',async()=>{
  const {capture,report,source}=make('fixture-replay')
  const snapshots=await Promise.all([rehearsal.capture(capture,source),rehearsal.capture(capture,source)])
  expect(snapshots.map(x=>x.status).sort()).toEqual(['captured','replayed'])
  const reports=await Promise.all([rehearsal.publish(report),rehearsal.publish(report)])
  expect(reports.map(x=>x.status).sort()).toEqual(['published','replayed'])
  expect(await rehearsal.capture({...capture,runAt:'2027-01-01T23:00:00.000Z'},
    {...source,sourceRevision:'fixture-corrected',count:3})).toMatchObject({status:'source_conflict'})
  const result=await db.query("SELECT source_revision,agenda_count FROM ayn_analytics_rehearsal.snapshots WHERE workspace_id='fixture-replay'")
  expect(result.rows).toEqual([{source_revision:'fixture-source-1',agenda_count:2}])
  await expect(db.query("UPDATE ayn_analytics_rehearsal.snapshots SET agenda_count=3 WHERE workspace_id='fixture-replay'"))
    .rejects.toMatchObject({code:'42501'})
})

it('returns the previous date as stale context only, scoped by workspace and metric version',async()=>{
  const past=make('fixture-stale','2026-12-31')
  await rehearsal.capture(past.capture,past.source)
  await rehearsal.publish(past.report)
  expect(await rehearsal.publish(make('fixture-stale').report))
    .toEqual({status:'waiting_for_snapshot',businessDate:'2027-01-01',previousReportDate:'2026-12-31'})
  expect(await rehearsal.publish(make('fixture-other').report)).toMatchObject({previousReportDate:null})
  expect(await rehearsal.publish(make('fixture-stale',undefined,'v2').report)).toMatchObject({previousReportDate:null})
  expect((await db.query("SELECT agenda_count FROM ayn_analytics_rehearsal.snapshots WHERE workspace_id='fixture-other'")).rows).toHaveLength(0)
})

it('rejects nonsynthetic jobs and invalid metrics before storage',async()=>{
  const {capture,source}=make('fixture-only')
  await expect(rehearsal.capture({...capture,synthetic:false},source)).rejects.toThrow()
  await expect(rehearsal.capture({...capture,workspaceId:'real-workspace'},source)).rejects.toThrow()
  await expect(rehearsal.capture(capture,{...source,metric:'political-support'})).rejects.toThrow()
  await expect(rehearsal.capture({...capture,businessDate:'2027-02-29'},source)).rejects.toThrow()
})
