import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {executiveSnapshotPath,executiveSnapshotResponse,executiveSnapshotStatus,executiveSnapshotStatusPath} from '../../packages/contracts/src/index'
import {executiveSnapshotFixtureRoutes} from '../../apps/api/src/analytics/executive-snapshot-routes'
import {createWibSnapshotRehearsal,wibRehearsalSchedule} from '../../apps/api/src/analytics/wib-snapshot-rehearsal'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'

const origin='https://snapshot.example.invalid'
const day='2027-01-01',clock=wibRehearsalSchedule(day),iso=(n:number)=>new Date(n).toISOString()
const authExpiry=Math.floor(Date.now()/1000)+3600
const identities={owner:'1',assistant:'2',outsider:'3',treasurer:'4',revoked:'5'} as const
type Actor=keyof typeof identities
const token=(actor:Actor)=>identities[actor].repeat(64)
const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'ayn-test.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
let db:PGlite

function request({
  mode='development',scope='fixture-office',actor='owner',session=actor,at=clock.reportAtMs+1,status=true,query='date=2027-01-01&metricVersion=v1',
}:{
  mode?:string;scope?:string; actor?:Actor|null;session?:Actor|null;at?:number;status?:boolean;query?:string
}={}){
  const app=executiveSnapshotFixtureRoutes(
    async subject=>subject&&Object.hasOwn(identities,subject)?{subject,email:subject+'@example.invalid',expiresAt:authExpiry}:undefined,
    ()=>db,()=>at,
  )
  const headers=new Headers()
  if(actor)headers.set('Cf-Access-Jwt-Assertion',actor)
  if(session)headers.set('Cookie',sessionCookie+'='+token(session))
  return app.request(origin+(status?executiveSnapshotStatusPath(scope):executiveSnapshotPath(scope))+'?'+query,{headers},{...env,APP_MODE:mode})
}
beforeAll(async()=>{
  db=new PGlite()
  for(const n of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role'])
    await db.exec(await readFile(new URL('../../database/postgres/'+n+'.sql',import.meta.url),'utf8'))
  await db.exec(await readFile(new URL('../fixtures/wib-analytics-rehearsal.sql',import.meta.url),'utf8'))
  await db.exec(`INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Fixture'),('fixture-other','Other'),
    ('fixture-late','Late'),('fixture-captured','Captured'),('unlisted','Unlisted');`)
  for(const name of Object.keys(identities) as Actor[]){
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[name,name+'@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at,revoked_at) VALUES ($1,$2,1,$3,$4)',
      [await hashToken(token(name)),name,authExpiry,name==='revoked'?2:null])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
    ('owner-office','owner','fixture-office','owner',NULL,1,$1),
    ('owner-other','outsider','fixture-other','owner',NULL,1,$1),
    ('owner-late','owner','fixture-late','owner',NULL,1,$1),
    ('owner-captured','owner','fixture-captured','owner',NULL,1,$1),
    ('owner-unlisted','owner','unlisted','owner',NULL,1,$1),
    ('revoked-office','revoked','fixture-office','owner',NULL,1,$1),
    ('pa-office','assistant','fixture-office','assistant','owner-office',1,$1),
    ('cash-office','treasurer','fixture-office','treasurer','owner-office',1,$1)`,[authExpiry])
  const rehearsal=createWibSnapshotRehearsal(db)
  for(const [workspaceId,businessDate,count,publish] of [
    ['fixture-office',day,0,true],['fixture-late','2026-12-31',44,true],['fixture-captured',day,7,false],
  ] as const){
    const due=wibRehearsalSchedule(businessDate)
    const run={synthetic:true,workspaceId,businessDate,metricVersion:'v1'}
    await rehearsal.capture({...run,runAt:iso(due.analyticsAtMs)},{
      metric:'active_office_agenda_starts',workspaceId,count,windowFrom:iso(due.fromMs),windowToExclusive:iso(due.toMs),
      sourceRevision:'fixture-rev-1',completedThrough:iso(due.toMs),
    })
    if(publish)await rehearsal.publish({...run,runAt:iso(due.reportAtMs)})
  }
  // Minimal SELECT for this isolated HTTP test. No storage or public grant is added.
  await db.exec(`GRANT USAGE ON SCHEMA ayn_analytics_rehearsal TO ayn_staging_iam_agenda;
    GRANT SELECT ON ALL TABLES IN SCHEMA ayn_analytics_rehearsal TO ayn_staging_iam_agenda;
    SET ROLE ayn_staging_iam_agenda;`)
},20000)
afterAll(()=>db?.close())

it('returns a published zero and exact source/window to both eligible roles',async()=>{
  for(const actor of ['owner','assistant'] as const){
    const res=await request({actor,status:false})
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(executiveSnapshotResponse.parse(await res.json())).toEqual({
      businessDate:day,metricVersion:'v1',synthetic:true,timezone:'Asia/Jakarta',
      metric:'active_office_agenda_starts',sourceRevision:'fixture-rev-1',publishedAt:iso(clock.reportAtMs),
      dataWindow:{from:iso(clock.fromMs),toExclusive:iso(clock.toMs)},count:0,
    })
  }
  expect(executiveSnapshotStatus.parse(await (await request()).json())).toMatchObject({state:'published'})
})

it('distinguishes timing and delayed status rather than passing off a previous report as current',async()=>{
  const states=async (scope:string,at:number)=>executiveSnapshotStatus.parse(await (await request({scope,at})).json())
  expect(await states('fixture-late',clock.analyticsAtMs-1)).toMatchObject({state:'not_due'})
  const late=await states('fixture-late',clock.reportAtMs)
  expect(late).toMatchObject({state:'waiting_for_snapshot',previousReportDate:'2026-12-31'})
  expect(late).not.toHaveProperty('count')
  expect((await request({scope:'fixture-late',status:false})).status).toBe(404)
  expect(await states('fixture-captured',clock.reportAtMs)).toMatchObject({state:'waiting_for_publication'})
  expect(await states('fixture-office',clock.reportAtMs-1)).toMatchObject({state:'waiting_for_publication'})
  expect((await request({scope:'fixture-captured',status:false})).status).toBe(404)
  expect(await states('fixture-captured',clock.reportAtMs+1000)).toMatchObject({state:'waiting_for_publication'})
})

it('denies missing credentials, invalid query, unauthorized workspace/role/session and nonfixture scope',async()=>{
  expect((await request({actor:null,session:null})).status).toBe(401)
  expect((await request({mode:'production'})).status).toBe(404)
  for(const args of [
    {actor:'outsider'},{actor:'treasurer'},{actor:'revoked'},{actor:'owner',session:'assistant'},{scope:'unlisted'},
  ] as const){
    const res=await request(args)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({error:{code:'not_found'}})
  }
  for(const query of ['date=2027-02-29&metricVersion=v1','date=2027-01-01&metricVersion=v1&metricVersion=v2','date=2027-01-01&asOf=x'])
    expect((await request({query})).status).toBe(400)
})
