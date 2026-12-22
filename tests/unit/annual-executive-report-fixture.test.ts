import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {annualExecutiveReportFixtureRoutes} from '../../apps/api/src/analytics/annual-executive-report-routes'
import {wibRehearsalSchedule} from '../../apps/api/src/analytics/wib-snapshot-rehearsal'
import {annualExecutiveReportPath,annualExecutiveReportResponse} from '../../packages/contracts/src/annual-executive-report'

const workspace='fixture-office'
const origin='https://ayn-annual-fixture.example.invalid'
const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'ayn-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
const expiresAt=4102444800
const people={owner:'1',assistant:'2',lead:'3',outsider:'4',revoked:'5'} as const
type Person=keyof typeof people
const token=(p:Person)=>people[p].repeat(64)
const verify=async (subject?:string)=>subject&&Object.hasOwn(people,subject)
  ? {subject,email:subject+'@example.invalid',expiresAt}:undefined
const clock=wibRehearsalSchedule('2027-01-01')
let db:PGlite
async function request({
  as:who='owner',cookie=who,scope=workspace,year='2026&metricVersion=v1',at=clock.reportAtMs,mode='development',
}:{
  as?:Person|null;cookie?:Person|null;scope?:string;year?:string;at?:number;mode?:string;
}={}){
  const routes=annualExecutiveReportFixtureRoutes(verify,()=>db,()=>at)
  const headers=new Headers()
  if(who)headers.set('Cf-Access-Jwt-Assertion',who)
  if(cookie)headers.set('Cookie',sessionCookie+'='+token(cookie))
  return routes.fetch(new Request(origin+annualExecutiveReportPath(scope)+'?year='+year,{headers}),{...env,APP_MODE:mode})
}

beforeAll(async()=>{
  db=new PGlite()
  for(const f of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role'])
    await db.exec(await readFile(new URL('../../database/postgres/'+f+'.sql',import.meta.url),'utf8'))
  await db.exec(await readFile(new URL('../fixtures/wib-analytics-rehearsal.sql',import.meta.url),'utf8'))
  await db.exec(`
    INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Fixture'),('fixture-other','Other');
    INSERT INTO ayn_office.access_events VALUES ('fixture-office','fixture-event','Fixture Event');
  `)
  for(const who of Object.keys(people) as Person[]){
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[who,who+'@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at,revoked_at) VALUES ($1,$2,1,$3,$4)',
      [await hashToken(token(who)),who,expiresAt,who==='revoked'?2:null])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
    ('owner-office','owner','fixture-office',NULL,'owner',NULL,1,$1),
    ('assistant-office','assistant','fixture-office',NULL,'assistant','owner-office',1,$1),
    ('lead-office','lead','fixture-office','fixture-event','event_lead','assistant-office',1,$1),
    ('owner-other','outsider','fixture-other',NULL,'owner',NULL,1,$1),
    ('revoked-office','revoked','fixture-office',NULL,'owner',NULL,1,$1)
  `,[expiresAt])
  await db.exec(`
    INSERT INTO ayn_analytics_rehearsal.snapshots
    SELECT 'fixture-office',d::date,'v1',
      extract(epoch FROM d-interval '31 hour')::bigint*1000,extract(epoch FROM d-interval '7 hour')::bigint*1000,
      extract(epoch FROM d-interval '4 hour')::bigint*1000,extract(epoch FROM d-interval '7 hour')::bigint*1000,
      'fixture-rev-1',CASE WHEN d::date='2027-01-01' THEN 5 ELSE 0 END
    FROM generate_series(timestamp '2026-01-01',timestamp '2027-01-02',interval '1 day') series(d);
    INSERT INTO ayn_analytics_rehearsal.reports
    SELECT workspace_id,business_date,metric_version,captured_at_ms+10800000
      FROM ayn_analytics_rehearsal.snapshots;
    INSERT INTO ayn_analytics_rehearsal.snapshots
    SELECT workspace_id,business_date,'v2',window_from_ms,window_to_ms,captured_at_ms,watermark_ms,'fixture-rev-2',9
      FROM ayn_analytics_rehearsal.snapshots WHERE business_date='2026-01-02';
    INSERT INTO ayn_analytics_rehearsal.reports
    SELECT workspace_id,business_date,metric_version,captured_at_ms+10800000
      FROM ayn_analytics_rehearsal.snapshots WHERE metric_version='v2';
    GRANT USAGE ON SCHEMA ayn_analytics_rehearsal TO ayn_staging_iam_agenda;
    GRANT SELECT ON ayn_analytics_rehearsal.snapshots,ayn_analytics_rehearsal.reports TO ayn_staging_iam_agenda;
    SET ROLE ayn_staging_iam_agenda;
  `)
},20000)
afterAll(()=>db?.close())

it('rolls up the complete WIB year without attributing business dates to the wrong window or metric',async()=>{
  const response=await request({as:'assistant'})
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  const report=annualExecutiveReportResponse.parse(await response.json())
  expect(report).toMatchObject({state:'ready_for_review',reportKind:'annual_agenda_preview',timezone:'Asia/Jakarta',
    annual:{from:'2026-01-01',toExclusive:'2027-01-01',expectedDays:365,publishedDays:365,count:5},
  })
  expect(report.publications[0]).toMatchObject({businessDate:'2026-01-02',revision:'fixture-rev-1',count:0})
  expect(report.publications.at(-1)).toMatchObject({businessDate:'2027-01-01',count:5})
  expect(report.months[0]).toMatchObject({expectedDays:31,publishedDays:31,count:0})
  expect(report.months[11]).toMatchObject({expectedDays:31,publishedDays:31,count:5})
  expect(report.quarters[3]).toMatchObject({from:'2026-10-01',toExclusive:'2027-01-01',expectedDays:92,count:5})
})

it('withholds totals on missing publications, labels absence and honors the publication cutoff exactly',async()=>{
  const partial=annualExecutiveReportResponse.parse(await (await request({at:clock.reportAtMs-1})).json())
  expect(partial).toMatchObject({state:'incomplete',annual:{count:null,publishedDays:364}})
  expect(partial.months[11]).toMatchObject({count:null,publishedDays:30})
  expect(partial.quarters[3]).toMatchObject({count:null,publishedDays:91})
  expect(partial.months[0]).toMatchObject({count:0,publishedDays:31})
  const version=annualExecutiveReportResponse.parse(await (await request({year:'2026&metricVersion=v2'})).json())
  expect(version).toMatchObject({state:'incomplete',annual:{count:null,publishedDays:1},publications:[{revision:'fixture-rev-2',count:9}]})
  const leap=annualExecutiveReportResponse.parse(await (await request({year:'2024&metricVersion=v1'})).json())
  expect(leap).toMatchObject({state:'no_publications',annual:{count:null,publishedDays:0,expectedDays:366}})
  expect(leap.months[1]).toMatchObject({expectedDays:29,publishedDays:0,count:null})
})

it('denies pooled or revoked sessions, event-only and cross-workspace mandates, and nonfixture mode',async()=>{
  for(const test of [
    {as:'lead'},{as:'outsider'},{as:'revoked'},{as:'owner',cookie:'assistant'},{scope:'fixture-other'},
    {scope:'another-workspace'},{mode:'production'},
  ] as const) expect((await request(test)).status).toBe(404)
  expect((await request({as:null})).status).toBe(401)
  for(const year of ['2026&metricVersion=v1&asOf=2026-01-01','2026&metricVersion=v1&metricVersion=v2','2099&metricVersion=v1'])
    expect((await request({year})).status).toBe(400)
})
