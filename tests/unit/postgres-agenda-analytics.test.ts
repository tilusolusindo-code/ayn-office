import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {agendaAnalyticsPath,agendaAnalyticsResponse} from '../../packages/contracts/src/index'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'

const origin='https://analytics-fixture.example.invalid'
const expiresAt=Math.floor(Date.now()/1000)+3600
const people={owner:'1',assistant:'2',other:'3',treasurer:'4',revoked:'5'} as const
type Person=keyof typeof people
const token=(person:Person)=>people[person].repeat(64)
let db:PGlite
function call(workspace='office',query='year=2026&cadence=month',person:Person|null='owner',cookie:Person|null=person) {
  const worker=createPostgresStaging(
    async subject=>subject&&subject in people?{subject,email:subject+'@example.invalid',expiresAt}:undefined,
    ()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}}),
  )
  const headers=new Headers()
  if(person)headers.set('Cf-Access-Jwt-Assertion',person)
  if(cookie)headers.set('Cookie',sessionCookie+'='+token(cookie))
  return worker.fetch(new Request(origin+agendaAnalyticsPath(workspace)+'?'+query,{headers}),{
    APP_MODE:'development',ACCESS_TEAM_DOMAIN:'ayn-test.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64),
    AYN_HYPERDRIVE:{connectionString:'isolated-analytics-fixture'},
  })
}
beforeAll(async()=>{
  db=new PGlite()
  for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role']) {
    await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
  }
  await db.exec("INSERT INTO ayn_office.workspaces VALUES ('office','Fixture'),('other','Separate'),('empty','Empty')")
  for(const person of Object.keys(people) as Person[]){
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[person,person+'@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at,revoked_at) VALUES ($1,$2,1,$3,$4)',
      [await hashToken(token(person)),person,expiresAt,person==='revoked'?2:null])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
    ('owner-office','owner','office','owner',NULL,1,$1),
    ('owner-empty','owner','empty','owner',NULL,1,$1),
    ('owner-other','other','other','owner',NULL,1,$1),
    ('revoked-office','revoked','office','owner',NULL,1,$1),
    ('assistant-office','assistant','office','assistant','owner-office',1,$1),
    ('cash-office','treasurer','office','treasurer','owner-office',1,$1)`,[expiresAt])
  const entry=(workspace:string,id:string,date:string,visibility='office',status='scheduled')=>{
    const at=Date.parse(date)
    return db.query(`INSERT INTO ayn_office.agenda_entries VALUES
      ($1,$2,'owner',$3,'Synthetic detail','','',$4,$5,$6,1,1,1,'owner')`,[workspace,id,visibility,at,at+3600000,status])
  }
  for(let n=0;n<32;n++)await entry('office','jan-'+n,'2025-12-31T17:00:00Z')
  await entry('office','march-end','2026-03-31T16:59:59Z')
  await entry('office','april-start','2026-03-31T17:00:00Z')
  await entry('office','next-year-start','2026-12-31T17:00:00Z')
  await entry('office','prior-year','2025-12-31T16:59:59Z')
  await entry('office','private','2026-05-01T01:00:00Z','principal')
  await entry('office','cancelled','2026-05-01T01:00:00Z','office','cancelled')
  await entry('other','cross','2026-01-01T00:00:00Z')
  await db.exec('SET ROLE ayn_staging_iam_agenda')
},20000)
afterAll(async()=>{await db?.close()})

it('aggregates beyond the 30-row Agenda page with WIB boundary and only aggregate fields',async()=>{
  const res=await call()
  expect(res.status).toBe(200)
  expect(res.headers.get('Cache-Control')).toBe('no-store')
  const raw=await res.text()
  expect(raw).not.toMatch(/Synthetic detail|jan-1|owner|principal|cancelled/)
  const data=agendaAnalyticsResponse.parse(JSON.parse(raw))
  expect(data.periods).toHaveLength(12)
  expect(data.periods[0]).toEqual({key:'2026-01',from:'2026-01-01',toExclusive:'2026-02-01',count:32})
  expect(data.periods.map(x=>x.count)).toEqual([32,0,1,1,0,0,0,0,0,0,0,0])
  expect(data.periods[11]?.toExclusive).toBe('2027-01-01')
})

it('reconciles month, quarter and year and excludes the next WIB year',async()=>{
  const as=(res:Response)=>res.json().then(agendaAnalyticsResponse.parse)
  const quarter=await as(await call('office','year=2026&cadence=quarter','assistant'))
  expect(quarter.periods.map(x=>[x.key,x.count])).toEqual([['2026-Q1',33],['2026-Q2',1],['2026-Q3',0],['2026-Q4',0]])
  const year=await as(await call('office','year=2026&cadence=year'))
  expect(year.periods).toEqual([{key:'2026',from:'2026-01-01',toExclusive:'2027-01-01',count:34}])
  expect((await as(await call('office','year=2027&cadence=year'))).periods[0]?.count).toBe(1)
  expect((await as(await call('empty','year=2026&cadence=month'))).periods.every(x=>x.count===0)).toBe(true)
})

it('checks the existing session and workspace mandate without confirming which failed',async()=>{
  expect((await call('office',undefined,null,null)).status).toBe(401)
  expect((await call('office',undefined,'owner',null)).status).toBe(401)
  for(const [person,cookie] of [['other','other'],['treasurer','treasurer'],['owner','other'],['revoked','revoked']] as const) {
    const res=await call('office',undefined,person,cookie)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({error:{code:'not_found'}})
  }
})

it('rejects noncanonical years, repeated params, extra keys and unsupported cadence',async()=>{
  for(const query of ['year=1999&cadence=month','year=02026&cadence=year','year=2026&cadence=week',
    'year=2026&cadence=month&year=2027','year=2026&cadence=month&tag=private','year=2026']){
    expect((await call('office',query)).status).toBe(400)
  }
})
