import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {syntheticAgendaPipeline} from '../../apps/api/src/analytics/synthetic-agenda-pipeline'
import {wibRehearsalSchedule} from '../../apps/api/src/analytics/wib-snapshot-rehearsal'

const day='2027-01-01', clock=wibRehearsalSchedule(day)
const iso=(ms:number)=>new Date(ms).toISOString()
const run=(workspaceId:string,at=clock.analyticsAtMs)=>({synthetic:true,workspaceId,businessDate:day,metricVersion:'v1',runAt:iso(at)})
let db:PGlite
let pipeline:ReturnType<typeof syntheticAgendaPipeline>
beforeAll(async()=>{
  db=new PGlite()
  await db.exec(await readFile(new URL('../fixtures/wib-analytics-rehearsal.sql',import.meta.url),'utf8'))
  pipeline=syntheticAgendaPipeline(db)
},20000)
afterAll(()=>db?.close())

type SourceRow={id:string;received?:number;starts?:number;visibility?:string;status?:string}
async function deliver(workspace:string,revision:number,expected:unknown[],rows:SourceRow[],
  options:{announced?:number;completedThrough?:number}={}) {
  await db.exec('RESET ROLE')
  try {
    await db.transaction(async tx=>{
      await tx.query(`INSERT INTO ayn_analytics_rehearsal.source_manifests VALUES ($1,$2,$3,$4,$5,$6)`,
        [workspace,day,revision,options.announced??clock.toMs,options.completedThrough??clock.toMs,JSON.stringify(expected)])
      for(const row of rows)await tx.query(`
        INSERT INTO ayn_analytics_rehearsal.source_agenda_rows VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [workspace,day,revision,row.id,row.starts??clock.fromMs,row.received??clock.toMs,row.visibility??'office',row.status??'scheduled'])
    })
  } finally {
    await db.exec('SET ROLE ayn_analytics_rehearsal_writer')
  }
}

it('waits for one late manifest row, then publishes the same verified snapshot end-to-end',async()=>{
  const ws='fixture-delayed'
  await deliver(ws,1,['fixture-office','fixture-private','fixture-cancelled'],[
    {id:'fixture-office',received:clock.reportAtMs+1},
    {id:'fixture-private',visibility:'principal'},
    {id:'fixture-cancelled',status:'cancelled'},
  ])
  expect(await pipeline.capture(run(ws))).toMatchObject({status:'waiting_for_source',missing:1})
  expect(await pipeline.executiveReport(run(ws,clock.reportAtMs))).toMatchObject({status:'waiting_for_snapshot',previousReportDate:null})
  expect(await pipeline.capture(run(ws,clock.reportAtMs+1))).toMatchObject({status:'captured'})
  const at=clock.reportAtMs+2
  const first=await pipeline.executiveReport(run(ws,at))
  expect(first).toEqual({status:'published',report:{metric:'active_office_agenda_starts',businessDate:day,
    metricVersion:'v1',timezone:'Asia/Jakarta',dataWindow:{from:iso(clock.fromMs),toExclusive:iso(clock.toMs)},
    count:1,sourceRevision:'fixture-rev-1',publishedAt:iso(at)}})
  expect(await pipeline.executiveReport(run(ws,at+1))).toEqual({...first,status:'replayed'})
})

it('does not mistake an equal number of different rows for completeness',async()=>{
  const ws='fixture-wrong-identity'
  await deliver(ws,1,['fixture-expected'],[{id:'fixture-unexpected'}])
  expect(await pipeline.capture(run(ws))).toEqual({status:'invalid_manifest',missing:1,extra:1,outsideWindow:0})
  expect(await pipeline.executiveReport(run(ws,clock.reportAtMs))).toMatchObject({status:'waiting_for_snapshot'})
})

it('distinguishes completeness with zero from incomplete coverage, invalid manifests and missing feeds',async()=>{
  const empty='fixture-zero'
  await deliver(empty,1,[],[])
  expect(await pipeline.capture(run(empty))).toMatchObject({status:'captured'})
  expect(await pipeline.executiveReport(run(empty,clock.reportAtMs))).toMatchObject({status:'published',report:{count:0}})
  await deliver('fixture-partial',1,[],[],{completedThrough:clock.toMs-1})
  expect(await pipeline.capture(run('fixture-partial'))).toMatchObject({status:'waiting_for_source',missing:0})
  await deliver('fixture-outside',1,['fixture-one'],[{id:'fixture-one',starts:clock.toMs}])
  expect(await pipeline.capture(run('fixture-outside'))).toMatchObject({status:'invalid_manifest',outsideWindow:1})
  await deliver('fixture-duplicate',1,['fixture-one','fixture-one'],[{id:'fixture-one'}])
  expect(await pipeline.capture(run('fixture-duplicate'))).toMatchObject({status:'invalid_manifest'})
  expect(await pipeline.capture(run('fixture-unlisted'))).toMatchObject({status:'waiting_for_manifest'})
})

it('retains the original report when a later source revision is complete and scopes replays to one workspace',async()=>{
  const ws='fixture-new-revision'
  await deliver(ws,1,['fixture-one'],[{id:'fixture-one'}])
  const revisedAt=clock.reportAtMs+3_600_000
  await deliver(ws,2,['fixture-one','fixture-two'],[{id:'fixture-one',received:revisedAt},{id:'fixture-two',received:revisedAt}],{announced:revisedAt})
  expect(await pipeline.capture(run(ws))).toMatchObject({status:'captured'})
  const original=await pipeline.executiveReport(run(ws,clock.reportAtMs))
  expect(original).toMatchObject({status:'published',report:{count:1,sourceRevision:'fixture-rev-1'}})
  expect(await pipeline.capture(run(ws,revisedAt))).toMatchObject({status:'source_conflict'})
  expect(await pipeline.executiveReport(run(ws,revisedAt))).toEqual({...original,status:'replayed'})
  expect(await pipeline.executiveReport(run('fixture-other-space',revisedAt))).toMatchObject({status:'waiting_for_snapshot',previousReportDate:null})
  await expect(db.query('UPDATE ayn_analytics_rehearsal.source_manifests SET expected_ids=\'[]\'')).rejects.toMatchObject({code:'42501'})
  await expect(db.query("INSERT INTO ayn_analytics_rehearsal.source_manifests VALUES ('fixture-write',$1,1,$2,$2,'[]')",[day,clock.toMs])).rejects.toMatchObject({code:'42501'})
})
