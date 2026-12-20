import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {annualExecutiveArtifactFixtureRoutes} from '../../apps/api/src/analytics/annual-executive-artifact-routes'
import {annualArtifactPath,annualArtifactResponse} from '../../packages/contracts/src/annual-executive-artifact'
import {wibRehearsalSchedule} from '../../apps/api/src/analytics/wib-snapshot-rehearsal'

let db:PGlite
const workspace='fixture-office'
const clock=wibRehearsalSchedule('2027-01-01').reportAtMs
const fixture={year:'2026',metricVersion:'v1'}
const roles={owner:'a',assistant:'b',outsider:'c'} as const
const expiresAt=4102444800
const origin='https://ayn-archive-fixture.example.invalid'
const token=(who:keyof typeof roles)=>roles[who].repeat(64)
beforeAll(async()=>{
  db=new PGlite()
  for(const f of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role'])
    await db.exec(await readFile(new URL('../../database/postgres/'+f+'.sql',import.meta.url),'utf8'))
  for(const f of ['wib-analytics-rehearsal','annual-executive-artifacts','annual-executive-review-requests'])
    await db.exec(await readFile(new URL('../fixtures/'+f+'.sql',import.meta.url),'utf8'))
  await db.exec("INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Fixture'),('fixture-other','Other');")
  for(const [who,key] of Object.entries(roles)){
    const hash=await hashToken(key.repeat(64))
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[who,who+'@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',[hash,who,expiresAt])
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

async function request({
  artifact='fixture-workflow',action,who='assistant',scope=workspace,mode='development',
  from=origin,at=clock+2000,body,
}:{
  artifact?:string;action?:Parameters<typeof annualArtifactPath>[2];who?:keyof typeof roles|null;scope?:string;mode?:string;
  from?:string;at?:number;body?:unknown;
}={}){
  const verify=async (subject?:string)=>subject&&Object.hasOwn(roles,subject)
    ?{subject,email:subject+'@example.invalid',expiresAt}:undefined
  const route=annualExecutiveArtifactFixtureRoutes(verify,()=>db,()=>at)
  const headers=new Headers({Origin:from})
  if(who){
    headers.set('Cf-Access-Jwt-Assertion',who)
    headers.set('Cookie',sessionCookie+'='+token(who))
  }
  if(body!==undefined)headers.set('Content-Type','application/json')
  return route.fetch(new Request(origin+annualArtifactPath(scope,artifact,action),{
    method:action?'POST':'GET',headers,body:body===undefined?undefined:JSON.stringify(body),
  }),{APP_MODE:mode,ACCESS_TEAM_DOMAIN:'ayn-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)})
}
const move=async (action:Parameters<typeof annualArtifactPath>[2],who:keyof typeof roles,body?:unknown,artifact?:string,at?:number)=>
  (await request({action,who,body,artifact,at})).status
const view=async (artifact?:string)=>annualArtifactResponse.parse(await (await request({artifact})).json())

it('progresses a server-derived fixture from draft through distinct owner review to scoped immutable final',async()=>{
  expect((await request()).status).toBe(404)
  expect(await move('draft','assistant',{...fixture,report:{count:999}})).toBe(400)
  expect(await move('draft','assistant',fixture)).toBe(204)
  expect(await move('draft','assistant',fixture)).toBe(404)
  expect(await view()).toMatchObject({state:'draft',requestedAt:null})
  expect(await move('review','owner',{decision:'approve'})).toBe(404)
  expect(await move('request-review','owner')).toBe(404)
  expect(await move('request-review','assistant')).toBe(204)
  expect(await move('request-review','assistant')).toBe(404)
  expect(await view()).toMatchObject({state:'review_requested',requestedAt:new Date(clock+2000).toISOString()})
  expect(await move('review','assistant',{decision:'approve'})).toBe(404)
  expect(await move('finalize','owner')).toBe(404)
  expect(await move('review','owner',{decision:'approve'})).toBe(204)
  expect(await view()).toMatchObject({state:'approved'})
  expect(await move('finalize','assistant')).toBe(404)
  expect(await move('finalize','owner')).toBe(204)
  expect(await move('finalize','owner')).toBe(404)
  const closed=await view()
  expect(closed).toMatchObject({state:'final',report:{annual:{count:5,publishedDays:365}}})
  expect(JSON.stringify(closed)).not.toMatch(/example\.invalid|actor_subject|creator|fixture-office/)
  expect((await request({who:'outsider'})).status).toBe(404)
  expect((await request({scope:'fixture-other'})).status).toBe(404)
  expect((await request({who:null})).status).toBe(401)
  expect((await request({mode:'production'})).status).toBe(404)
  expect((await request({action:'draft',body:fixture,artifact:'fixture-other-artifact',from:'https://foreign.example.invalid'})).status).toBe(403)
})

it('keeps a requested incomplete draft frozen after missing days publish and refuses finalization',async()=>{
  const id='fixture-early'
  expect(await move('draft','assistant',fixture,id,clock-1)).toBe(204)
  expect(await move('request-review','assistant',undefined,id)).toBe(204)
  expect(await move('review','owner',{decision:'approve'},id)).toBe(204)
  expect(await move('finalize','owner',undefined,id)).toBe(404)
  expect(await view(id)).toMatchObject({state:'approved',report:{annual:{count:null,publishedDays:364}}})
  await expect(db.query('DELETE FROM ayn_analytics_rehearsal.annual_review_requests')).rejects.toMatchObject({code:'42501'})
})
