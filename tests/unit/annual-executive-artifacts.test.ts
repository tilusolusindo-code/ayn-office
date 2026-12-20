import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {annualExecutiveArtifactsFixture} from '../../apps/api/src/analytics/annual-executive-artifacts'
import {wibRehearsalSchedule} from '../../apps/api/src/analytics/wib-snapshot-rehearsal'

let db:PGlite
const workspace='fixture-office'
const clock=wibRehearsalSchedule('2027-01-01').reportAtMs
const fixture={year:'2026',metricVersion:'v1'}
const roles={owner:'a',assistant:'b',outsider:'c'} as const
const expiresAt=4102444800
const lifecycle=(who:keyof typeof roles,at=clock,scope=workspace)=>annualExecutiveArtifactsFixture(
  db,{subject:who,email:who+'@example.invalid',expiresAt},roles[who].repeat(64),scope,()=>at,
)
beforeAll(async()=>{
  db=new PGlite()
  for(const f of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role'])
    await db.exec(await readFile(new URL('../../database/postgres/'+f+'.sql',import.meta.url),'utf8'))
  for(const f of ['wib-analytics-rehearsal','annual-executive-artifacts'])
    await db.exec(await readFile(new URL('../fixtures/'+f+'.sql',import.meta.url),'utf8'))
  await db.exec("INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Fixture'),('fixture-other','Other');")
  for(const [who,key] of Object.entries(roles)){
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[who,who+'@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',[key.repeat(64),who,expiresAt])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
    ('fixture-owner','owner','fixture-office','owner',NULL,1,$1),
    ('fixture-assistant','assistant','fixture-office','assistant','fixture-owner',1,$1),
    ('fixture-other','outsider','fixture-other','owner',NULL,1,$1)
  `,[expiresAt])
  await db.exec(`
    INSERT INTO ayn_analytics_rehearsal.snapshots
    SELECT 'fixture-office',d::date,'v1',
      extract(epoch FROM d-interval '31 hour')::bigint*1000,extract(epoch FROM d-interval '7 hour')::bigint*1000,
      extract(epoch FROM d-interval '4 hour')::bigint*1000,extract(epoch FROM d-interval '7 hour')::bigint*1000,
      'fixture-rev-1',CASE WHEN d::date='2027-01-01' THEN 5 ELSE 0 END
    FROM generate_series(timestamp '2026-01-02',timestamp '2027-01-01',interval '1 day') series(d);
    INSERT INTO ayn_analytics_rehearsal.reports
    SELECT workspace_id,business_date,metric_version,captured_at_ms+10800000 FROM ayn_analytics_rehearsal.snapshots;
    GRANT SELECT ON ayn_analytics_rehearsal.snapshots,ayn_analytics_rehearsal.reports TO ayn_staging_iam_agenda;
    SET ROLE ayn_staging_iam_agenda;
  `)
},20000)
afterAll(()=>db?.close())

it('freezes the reviewed complete source, permits distinct owner approval and one final only per version',async()=>{
  const id='fixture-final'
  const pa=lifecycle('assistant')
  const owner=lifecycle('owner',clock+1000)
  expect(await pa.draft(id,fixture)).toBe(true)
  expect(await pa.draft(id,fixture)).toBe(false)
  expect(await pa.review(id,'approve')).toBe(false)
  expect(await owner.finalize(id)).toBe(false)
  expect(await owner.review(id,'approve')).toBe(true)
  expect(await owner.review(id,'return')).toBe(false)
  expect(await owner.finalize(id)).toBe(true)
  expect(await owner.finalize(id)).toBe(false)
  expect(await pa.draft('fixture-duplicate-final',fixture)).toBe(true)
  expect(await owner.review('fixture-duplicate-final','approve')).toBe(true)
  expect(await owner.finalize('fixture-duplicate-final')).toBe(false)
  const before=await owner.read(id)
  expect(before).toMatchObject({state:'final',report:{annual:{count:5,publishedDays:365}}})
  await db.exec(`RESET ROLE;
    INSERT INTO ayn_analytics_rehearsal.source_manifests VALUES
      ('fixture-office','2027-01-01',99,${clock+2000},${clock},'[]');
    SET ROLE ayn_staging_iam_agenda`)
  expect(await lifecycle('owner',clock+5000).read(id)).toEqual(before)
  await expect(db.query('DELETE FROM ayn_analytics_rehearsal.annual_drafts')).rejects.toMatchObject({code:'42501'})
})

it('keeps early drafts incomplete after late data and denies wrong workspace, self-review or returned draft',async()=>{
  const id='fixture-incomplete'
  const owner=lifecycle('owner',clock+1)
  expect(await lifecycle('assistant',clock-1).draft(id,fixture)).toBe(true)
  expect(await lifecycle('assistant',clock-2).read(id)).toBeNull()
  expect(await lifecycle('outsider',clock+1).read(id)).toBeNull()
  expect(await lifecycle('outsider',clock+1).review(id,'approve')).toBe(false)
  expect(await owner.review(id,'approve')).toBe(true)
  expect(await owner.finalize(id)).toBe(false)
  expect(await owner.read(id)).toMatchObject({state:'approved',report:{annual:{count:null,publishedDays:364}}})
  expect(await owner.draft('fixture-self-review',fixture)).toBe(true)
  expect(await owner.review('fixture-self-review','approve')).toBe(false)
  expect(await lifecycle('assistant').draft('fixture-return',fixture)).toBe(true)
  expect(await owner.review('fixture-return','return')).toBe(true)
  expect(await owner.finalize('fixture-return')).toBe(false)
  expect(await owner.read('fixture-return')).toMatchObject({state:'returned'})
})
