import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {readFixtureReportManifest} from '../../apps/api/src/analytics/fixture-report-manifest'
import {createWibSnapshotRehearsal,wibRehearsalSchedule} from '../../apps/api/src/analytics/wib-snapshot-rehearsal'

let db:PGlite
const businessDate='2027-01-01'
const clock=wibRehearsalSchedule(businessDate)
const iso=(at:number)=>new Date(at).toISOString()
const workspaceId='fixture-office'
const metricVersion='v1'
const ownerSession='a'.repeat(64),outsiderSession='b'.repeat(64)
const owner={subject:'owner',email:'owner@example.invalid',expiresAt:4_102_444_800}
const outsider={...owner,subject:'outsider',email:'outsider@example.invalid'}
const base={synthetic:true,workspaceId,businessDate,metricVersion,runAt:iso(clock.reportAtMs)}
const read=(req:unknown=base)=>readFixtureReportManifest(db,owner,ownerSession,req)
const capture=async (scope:string,version:string,revision:string,count:number,publish=true,businessDay=businessDate)=>{
  const rehearsal=createWibSnapshotRehearsal(db)
  const schedule=wibRehearsalSchedule(businessDay)
  const job={synthetic:true,workspaceId:scope,businessDate:businessDay,metricVersion:version}
  const result=await rehearsal.capture({...job,runAt:iso(schedule.analyticsAtMs)},{
    metric:'active_office_agenda_starts',workspaceId:scope,sourceRevision:revision,count,
    windowFrom:iso(schedule.fromMs),windowToExclusive:iso(schedule.toMs),
    completedThrough:iso(schedule.toMs+1),
  })
  expect(result.status).toBe('captured')
  if(publish)expect(await rehearsal.publish({...job,runAt:iso(schedule.reportAtMs)}))
    .toMatchObject({status:'published'})
}

beforeAll(async()=>{
  db=new PGlite()
  for(const file of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role'])
    await db.exec(await readFile(new URL('../../database/postgres/'+file+'.sql',import.meta.url),'utf8'))
  await db.exec(await readFile(new URL('../fixtures/wib-analytics-rehearsal.sql',import.meta.url),'utf8'))
  await db.exec(`
    INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Fixture'),('fixture-other','Other');
    INSERT INTO ayn_office.identities VALUES ('owner','owner@example.invalid',1),('outsider','outsider@example.invalid',1);
    INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES
      ('${ownerSession}','owner',1,4102444800),('${outsiderSession}','outsider',1,4102444800);
    INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
      ('mandate-office','owner','fixture-office','owner',NULL,1,4102444800),
      ('mandate-other','outsider','fixture-other','owner',NULL,1,4102444800);
  `)
  await db.exec('SET ROLE ayn_analytics_rehearsal_writer')
  await capture(workspaceId,'v1','fixture-rev-1',0)
  await capture(workspaceId,'v2','fixture-rev-2',3)
  await capture(workspaceId,'v3','fixture-rev-3',7,false)
  await capture('fixture-other','v1','fixture-other-rev',9)
  await capture(workspaceId,'v1','fixture-next-day',11,true,'2027-01-02')
  await db.exec(`RESET ROLE;
    GRANT USAGE ON SCHEMA ayn_analytics_rehearsal TO ayn_staging_iam_agenda;
    GRANT SELECT ON ayn_analytics_rehearsal.reports,ayn_analytics_rehearsal.snapshots TO ayn_staging_iam_agenda;
    SET ROLE ayn_staging_iam_agenda;
  `)
},20000)
afterAll(()=>db?.close())

it('returns exact immutable scoped artifact, time window, revision, metric and watermarked zero',async()=>{
  const manifest=await read()
  expect(manifest).toMatchObject({
    manifestVersion:1,synthetic:true,artifact:{
      kind:'published_agenda_snapshot',id:'fixture-executive-agenda:fixture-office:2027-01-01:v1',
      workspaceId,businessDate,metricVersion,publishedAt:iso(clock.reportAtMs),capturedAt:iso(clock.analyticsAtMs),
    },
    period:{granularity:'day',timezone:'Asia/Jakarta',from:iso(clock.fromMs),toExclusive:iso(clock.toMs)},
    source:{kind:'synthetic_office_agenda',revision:'fixture-rev-1'},
    metric:{id:'active_office_agenda_starts',version:'v1',count:0},
    coverage:{status:'fixture_window_closed',evidence:'persisted_fixture_watermark',completedThrough:iso(clock.toMs+1)},
    limitations:expect.arrayContaining(['one_closed_wib_day_not_annual','source_identity_reconciliation_not_attested_by_snapshot']),
  })
  expect(Object.isFrozen(manifest?.artifact)).toBe(true)
  expect(Object.isFrozen(manifest?.limitations)).toBe(true)
  expect(JSON.stringify(manifest)).not.toContain('@example.invalid')
})

it('keeps artifact bytes stable after a new source revision, metric version and later report',async()=>{
  const before=await read()
  expect(before).not.toBeNull()
  await db.exec(`RESET ROLE;
    INSERT INTO ayn_analytics_rehearsal.source_manifests VALUES
      ('fixture-office','2027-01-01',99,${clock.reportAtMs+1},${clock.toMs},'["fixture-late-arrival"]');
    INSERT INTO ayn_analytics_rehearsal.source_agenda_rows VALUES
      ('fixture-office','2027-01-01',99,'fixture-late-arrival',${clock.fromMs},${clock.reportAtMs+1},'office','scheduled');
    SET ROLE ayn_staging_iam_agenda;
  `)
  const newer=await read({...base,metricVersion:'v2'})
  expect(newer?.artifact.id).not.toBe(before?.artifact.id)
  expect(newer?.metric).toMatchObject({version:'v2',count:3})
  expect(newer?.source.revision).toBe('fixture-rev-2')
  const later=await read({...base,runAt:'2027-01-10T23:00:00.000Z'})
  expect(JSON.stringify(later)).toBe(JSON.stringify(before))
  await expect(db.query("UPDATE ayn_analytics_rehearsal.snapshots SET agenda_count=38 WHERE workspace_id='fixture-office'"))
    .rejects.toMatchObject({code:'42501'})
})

it('returns no provenance before publication, for absent versions/dates, or without matching mandate and session',async()=>{
  for(const request of [
    {...base,runAt:iso(clock.reportAtMs-1)},
    {...base,metricVersion:'v3'},
    {...base,metricVersion:'v4'},
    {...base,businessDate:'2027-01-03',runAt:'2027-01-10T23:00:00.000Z'},
    {...base,workspaceId:'fixture-other'},
  ]) expect(await read(request)).toBeNull()
  expect(await readFixtureReportManifest(db,outsider,outsiderSession,base)).toBeNull()
  expect(await readFixtureReportManifest(db,owner,outsiderSession,base)).toBeNull()
  expect(await readFixtureReportManifest(db,outsider,outsiderSession,{...base,workspaceId:'fixture-other'}))
    .toMatchObject({artifact:{workspaceId:'fixture-other'},metric:{count:9}})
  await expect(read({...base,synthetic:false})).rejects.toThrow()
})
