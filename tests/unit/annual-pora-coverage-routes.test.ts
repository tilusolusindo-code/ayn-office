import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { hashToken } from '../../apps/api/src/access/repository'
import {annualPoraCoverageRoutes} from '../../apps/api/src/analytics/annual-pora-coverage-routes'
import {annualPoraBookResponse} from '../../packages/contracts/src/annual-pora-book-comparison'
import {annualPoraCoveragePath} from '../../packages/contracts/src/annual-pora-coverage'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import {postgresPoraReport} from '../../apps/api/src/pora/postgres-report'
import {scopePostgres} from '../../apps/api/src/postgres/request-scope'

const migrations = [
  '0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda','0009_staging_iam_agenda_role',
  '0011_staging_delegation_role','0018_pora_report_metadata','0022_staging_request_scope','0023_staging_pora_scoped','0026_finance_cash_ledger',
  '0027_finance_budgets','0028_pora_finance_snapshot',
]
const workspace='native-office'
const owner='native-owner',assistant='native-assistant',other='native-other-owner'
const expires=Math.floor(Date.now()/1000)+3600
const cookie=(p:string)=> (p===owner?'1':p===assistant?'2':'3').repeat(64)
const reviewCutoff=Date.parse('2027-01-03T00:00:00.000Z')
const finalAt=Math.floor(Date.parse('2026-10-01T00:00:00.000Z')/1000)
const eventStart=Date.parse('2025-12-31T17:00:00.000Z')
const mint='native-at-start', changed='native-after-audit', missing='native-no-lpj', foreignWorkspace='native-other'
let db:PGlite


beforeAll(async()=>{
  db=new PGlite()
  for (const m of migrations)
    await db.exec(await readFile(new URL('../../database/postgres/'+m+'.sql',import.meta.url),'utf8'))
  await db.exec(`
    INSERT INTO ayn_office.workspaces VALUES ('native-office','PORA'),('native-other','Different workspace');
    INSERT INTO ayn_office.identities VALUES ('native-owner','owner@example.invalid',1),
      ('native-assistant','assistant@example.invalid',1),('native-other-owner','other@example.invalid',1);
  `)
  for (const p of [owner,assistant,other]) await db.query(
    'INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
    [await hashToken(cookie(p)),p,expires])
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
    ('native-owner-mandate','native-owner','native-office','owner',NULL,1,$1),
    ('native-assistant-mandate','native-assistant','native-office','assistant','native-owner-mandate',1,$1),
    ('native-other-owner-mandate','native-other-owner','native-other','owner',NULL,1,$1)`,[expires])
  await db.exec(`INSERT INTO ayn_office.pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
    VALUES ('native-office','native-program','PORA','Fixture','native-owner-mandate','native-owner-mandate',1,1),
      ('native-other','native-other-program','PORA other','Fixture','native-other-owner-mandate','native-other-owner-mandate',1,1)`)
  for (const [w,p,m,id,start] of [
    [workspace,'native-program',owner,mint,eventStart],
    [workspace,'native-program',owner,changed,eventStart+86_400_000],
    [workspace,'native-program',owner,missing,eventStart+172_800_000],
    [workspace,'native-program',owner,'native-before',eventStart-1],
    [workspace,'native-program',owner,'native-excluded-next-year',Date.parse('2026-12-31T17:00:00.000Z')],
    [foreignWorkspace,'native-other-program',other,mint,eventStart],
  ] as const) {
    await db.query(`INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,
      starts_at_ms,ends_at_ms,status,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      VALUES ($1,$2,$3,'Event','Fixture','Synthetic',$4,$5,'completed',$6,$6,1,1)`,
    [w,id,p,start,start+3_600_000,m+'-mandate'])
  }

  await db.exec(`INSERT INTO ayn_office.finance_budget_lines
    (workspace_id,id,event_id,label,quantity,unit_price_idr,submitted_by,updated_by,status,updated_at)
    VALUES ('native-office','native-approved-rab','native-at-start','Fixture',100000,10000000,
      'native-assistant-mandate','native-owner-mandate','approved',1),
      ('native-office','native-pending-rab','native-at-start','Pending',1,99999,
      'native-assistant-mandate','native-assistant-mandate','pending',1)`)
  await db.exec(`INSERT INTO ayn_office.finance_entries
    (workspace_id,id,event_id,amount_idr,direction,occurred_on,memo,submitted_by,updated_by,status,note,updated_at)
    VALUES ('native-office','native-income','native-at-start',110,'income','2026-01-01','Fixture',
        'native-assistant-mandate','native-owner-mandate','approved','',1),
      ('native-office','native-expense','native-at-start',70,'expense','2026-01-01','Fixture',
        'native-assistant-mandate','native-owner-mandate','reconciled','Fixture',1),
      ('native-office','native-pending','native-at-start',1000,'expense','2026-01-01','Fixture',
        'native-assistant-mandate','native-assistant-mandate','pending','',1),
      ('native-office','native-other-first','native-after-audit',15,'expense','2026-01-02','Fixture',
        'native-assistant-mandate','native-owner-mandate','approved','',1),
      ('native-other','native-secret','native-at-start',99999,'expense','2026-01-01','Fixture',
        'native-other-owner-mandate','native-other-owner-mandate','approved','',1)`)

  // Finalize through the native trigger rather than manufacturing money snapshots.
  for (const id of [mint,changed]) {
    await db.query(`INSERT INTO ayn_office.pora_event_reports
      (workspace_id,event_id,results,evaluation,follow_up,author_mandate_id,updated_by,updated_at)
      VALUES ('native-office',$1,'Synthetic','Synthetic','Synthetic','native-assistant-mandate','native-assistant-mandate',$2)`,
    [id,finalAt-100])
    await db.query(`UPDATE ayn_office.pora_event_reports
      SET status='final',version=2,updated_by='native-owner-mandate',updated_at=$2
      WHERE workspace_id='native-office' AND event_id=$1`,[id,finalAt])
  }
  await db.query(`INSERT INTO ayn_office.finance_entries
    (workspace_id,id,event_id,amount_idr,direction,occurred_on,memo,submitted_by,updated_by,status,updated_at)
    VALUES ('native-office','native-late-book','native-after-audit',45,'expense','2026-11-01','Fixture',
      'native-assistant-mandate','native-owner-mandate','approved',$1)`,[finalAt+500])
  await db.exec(await readFile(new URL('../../database/postgres/0048_pora_report_finalized_at_ms.sql',import.meta.url),'utf8'))
  await db.exec('SET ROLE ayn_staging_iam_agenda')
},45_000)
afterAll(async()=>{ await db?.close() },20_000)

const origin='https://annual-pora.example.invalid'
const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'annual-pora-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
async function request({
  actor=owner,requested=workspace,token=actor?cookie(actor):undefined,at=reviewCutoff,
  year=2026,enabled=true,mode='development',mandate=actor+'-mandate',extra='',email,fail=false,method='GET',
}:{
  actor?:string|null;requested?:string;token?:string;at?:number;year?:number;enabled?:boolean;mode?:string;
  mandate?:string;extra?:string;email?:string;fail?:boolean;method?:string;
}={}){
  const verify=async (subject?:string)=>subject&&[owner,assistant,other].includes(subject)?{
    subject,email:email??(subject===owner?'owner':subject===assistant?'assistant':'other')+'@example.invalid',expiresAt:expires,
  }:undefined
  const route=annualPoraCoverageRoutes(verify,()=>{
    if(!enabled||fail)throw new Error('Internal confidential reference')
    return db
  },enabled?()=>true:undefined,()=>at)
  const headers=new Headers()
  if(actor)headers.set('Cf-Access-Jwt-Assertion',actor)
  if(token)headers.set('Cookie',sessionCookie+'='+token)
  return route.request(origin+annualPoraCoveragePath(requested,mandate,year)+extra,{method,headers},{...env,APP_MODE:mode})
}
const decode=async (r:Response)=>annualPoraBookResponse.parse(await r.json())

it('serves native completed-event coverage; only owner receives exact-version frozen/current discrepancy',async()=>{
  const response=await request()
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toContain('no-store')
  expect(response.headers.get('x-content-type-options')).toBe('nosniff')
  const result=await decode(response)
  expect(result).toMatchObject({
    coverage:'lpj_incomplete',counts:{completedEvents:3,finalLpj:2,unverifiedLpj:1},
    annualCash:{state:'withheld'},
  })
  expect(result.financeEvidence).toBeUndefined()
  expect(result.periodCounts).toBeUndefined()
  expect(result.events.map(e=>e.eventId)).toEqual([mint,changed,missing])
  expect(result.events[0]).toMatchObject({lpj:'final',reportVersion:2,finance:{
    state:'matches_current_book',deltas:[],frozen:{acceptedIncome:'110',acceptedExpense:'70'},
  }})
  expect(result.events[1]).toMatchObject({lpj:'final',reportVersion:2,finance:{
    state:'differs_from_current_book',deltas:['acceptedExpense'],frozen:{acceptedExpense:'15'},observed:{acceptedExpense:'60'},
  }})
  const pa=await decode(await request({actor:assistant}))
  expect(pa.counts).toEqual(result.counts)
  expect(pa.annualCash).toBeNull()
  expect(pa.events.map(e=>e.finance)).toEqual([null,null,null])
  expect(JSON.stringify(pa)).not.toMatch(/example\.invalid|acceptedExpense|observed|source title|reviewer/)
  const early=await decode(await request({at:(finalAt-1)*1000}))
  expect(early.events[0]).toMatchObject({lpj:'not_final_at_cutoff',reportVersion:null,finance:{state:'missing_eligible_snapshot'}})
})

it('defaults off, denies exact scope mismatches and exposes no database error details',async()=>{
  for(const opts of [
    {enabled:false},{mode:'production'},{actor:other},{requested:foreignWorkspace},
    {token:cookie(assistant)},{mandate:assistant+'-mandate'},{email:'different@example.invalid'},{method:'POST'},
  ])expect((await request(opts)).status).toBe(404)
  expect((await request({actor:null})).status).toBe(401)
  expect((await request({extra:'&year=2027'})).status).toBe(400)
  expect((await request({extra:'&at=1'})).status).toBe(400)
  const error=await request({fail:true})
  expect(error.status).toBe(503)
  expect(await error.json()).toEqual({error:{code:'unavailable'}})
})

it('mounts coverage in the real staging worker only when the opt-in is present',async()=>{
  const worker=createPostgresStaging(async token=>token===owner?
    {subject:owner,email:'owner@example.invalid',expiresAt:expires}:undefined,
  ()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}}))
  const request=new Request(origin+annualPoraCoveragePath(workspace,owner+'-mandate',2026,undefined,true),{
    headers:{'Cf-Access-Jwt-Assertion':owner,Cookie:sessionCookie+'='+cookie(owner)},
  })
  const bindings={...env,AYN_HYPERDRIVE:{connectionString:'postgresql://fixture.invalid/staging'}}
  expect((await worker.fetch(request,bindings)).status).toBe(404)
  const response=await worker.fetch(request,{...bindings,ENABLE_POSTGRES_STAGING_V33:'true'})
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toContain('no-store')
  expect(await decode(response)).toMatchObject({counts:{completedEvents:3},
    financeEvidence:{exactSnapshots:2,missingSnapshots:0,mismatchedSnapshots:0,frozenApprovedBudgetIdr:null},
  })
})

it('bounds details to 20, uses exact timestamp/ID ties, and preserves independent full cohort counts',async()=>{
  const start=eventStart+3*86_400_000
  await db.exec('RESET ROLE')
  await db.query(`INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,
    starts_at_ms,ends_at_ms,status,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
    SELECT 'native-office','page-'||lpad(i::text,2,'0'),'native-program','Page fixture','Fixture','Synthetic',
      $1,$2,'completed','native-owner-mandate','native-owner-mandate',1,1 FROM generate_series(0,21) s(i)`,[start,start+3_600_000])
  await db.exec(`INSERT INTO ayn_office.finance_entries
    (workspace_id,id,event_id,direction,amount_idr,occurred_on,memo,submitted_by,updated_by,status,updated_at)
    VALUES ('native-office','page-21-income','page-21','income',34,'2026-01-05','Synthetic fixture',
      'native-assistant-mandate','native-owner-mandate','approved',1)`)
  await db.query(`INSERT INTO ayn_office.pora_event_reports
    (workspace_id,event_id,results,evaluation,follow_up,author_mandate_id,updated_by,updated_at)
    VALUES ('native-office','page-21','Synthetic','Synthetic','Synthetic','native-assistant-mandate','native-assistant-mandate',$1)`,[finalAt-100])
  await db.query(`UPDATE ayn_office.pora_event_reports SET status='final',version=2,updated_by='native-owner-mandate',updated_at=$1
    WHERE workspace_id='native-office' AND event_id='page-21'`,[finalAt])
  await db.exec(`INSERT INTO ayn_office.finance_entries
    (workspace_id,id,event_id,direction,amount_idr,occurred_on,memo,submitted_by,updated_by,status,updated_at)
    VALUES ('native-office','page-21-late-income','page-21','income',9,'2026-11-02','Synthetic current book change',
      'native-assistant-mandate','native-owner-mandate','approved',1)`)
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  const first=await decode(await request({extra:'&evidence=finance&periods=activity&comparison=book'}))
  expect(first.financeEvidence).toEqual({exactSnapshots:3,missingSnapshots:0,mismatchedSnapshots:0,frozenApprovedBudgetIdr:null})
  expect(first.counts).toEqual({completedEvents:25,finalLpj:3,unverifiedLpj:22})
  expect(first.bookComparison).toEqual({basis:'current_book_against_exact_frozen_lpj',compared:3,matching:1,differing:2,
    withoutExactSnapshot:22,changes:{approvedBudget:0,acceptedIncome:1,acceptedExpense:1,reconciledExpense:0}})
  expect(first.events).toHaveLength(20)
  expect(first.next).toEqual({afterStartMs:start,afterId:'page-16'})
  expect(first.events.map(e=>e.eventId)).not.toContain('page-21')
  const extra='&'+new URLSearchParams({evidence:'finance',periods:'activity',comparison:'book',afterStartMs:String(first.next?.afterStartMs),afterId:first.next?.afterId??''})
  const second=await decode(await request({extra}))
  expect(second.counts).toEqual(first.counts)
  expect(second.financeEvidence).toEqual(first.financeEvidence)
  expect(second.bookComparison).toEqual(first.bookComparison)
  expect(second.periodCounts).toEqual(first.periodCounts)
  expect(second.periodCounts?.monthly[0]).toEqual({completedEvents:25,finalLpj:3,unverifiedLpj:22})
  expect(second.events.map(e=>e.eventId)).toEqual(['page-17','page-18','page-19','page-20','page-21'])
  expect(second.events.at(-1)).toMatchObject({lpj:'final',reportVersion:2,
    finance:{state:'differs_from_current_book',frozen:{acceptedIncome:'34'},observed:{acceptedIncome:'43'}}})
  expect(second.next).toBeNull()
  const pa=await decode(await request({actor:assistant,extra}))
  expect(pa.counts).toEqual(first.counts)
  expect(pa.financeEvidence).toBeNull()
  expect(pa.bookComparison).toBeNull()
  expect((await request({extra:'&comparison=book'})).status).toBe(400)
  expect(pa.events.every(e=>e.finance===null)).toBe(true)

  expect((await request({extra:'&afterId=page-16'})).status).toBe(400)
  expect((await request({extra:`&afterStartMs=${start+1}&afterId=page-16`})).status).toBe(404)
  expect((await request({extra:`&afterStartMs=${start}&afterId=does-not-exist`})).status).toBe(404)
  expect((await request({actor:other,requested:foreignWorkspace,extra})).status).toBe(404)
})

it('reports an exact closed cohort frozen budget and withholds it for absent or mismatched proof',async()=>{
  const event='native-before'
  const load=async()=>decode(await request({year:2025,extra:'&evidence=finance'}))
  expect((await load()).financeEvidence).toEqual({exactSnapshots:0,missingSnapshots:0,mismatchedSnapshots:0,frozenApprovedBudgetIdr:null})
  await db.exec('RESET ROLE')
  await db.query(`INSERT INTO ayn_office.pora_event_reports
    (workspace_id,event_id,results,evaluation,follow_up,author_mandate_id,updated_by,updated_at)
    VALUES ('native-office',$1,'Synthetic','Synthetic','Synthetic','native-assistant-mandate','native-assistant-mandate',$2)`,
  [event,finalAt-100])
  await db.query(`UPDATE ayn_office.pora_event_reports SET status='final',version=2,updated_by='native-owner-mandate',updated_at=$1
    WHERE workspace_id='native-office' AND event_id=$2`,[finalAt,event])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  const exact=await load()
  expect(exact.financeEvidence).toEqual({exactSnapshots:1,missingSnapshots:0,mismatchedSnapshots:0,frozenApprovedBudgetIdr:'0'})
  expect(exact.annualCash?.state).toBe('withheld')

  // Corrupt evidence with the fixture admin only: neither variant is an application write.
  await db.exec('RESET ROLE')
  await db.query('UPDATE ayn_office.pora_report_finance_snapshots SET report_version=1 WHERE workspace_id=$1 AND event_id=$2',[workspace,event])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  expect((await load()).financeEvidence).toEqual({exactSnapshots:0,missingSnapshots:0,mismatchedSnapshots:1,frozenApprovedBudgetIdr:null})
  await db.exec('RESET ROLE')
  await db.query('DELETE FROM ayn_office.pora_report_finance_snapshots WHERE workspace_id=$1 AND event_id=$2',[workspace,event])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  expect((await load()).financeEvidence).toEqual({exactSnapshots:0,missingSnapshots:1,mismatchedSnapshots:0,frozenApprovedBudgetIdr:null})
  expect((await request({extra:'&evidence=finance&evidence=finance'})).status).toBe(400)
})

it('buckets the scoped PORA cohort via the Worker at WIB year edges and carries LPJ gaps across quarters',async()=>{
  const first=Date.parse('2024-01-01T00:00:00+07:00')
  await db.exec('RESET ROLE')
  await db.query(`INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,
    starts_at_ms,ends_at_ms,status,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
    SELECT 'native-office',v.id,'native-program','Synthetic','Fixture','Synthetic',
      v.start,v.start+3600000,'completed','native-owner-mandate','native-owner-mandate',1,1
    FROM (VALUES ('out-before',$1::bigint-1),('first-in',$1::bigint),
      ('apr-in',$2::bigint),('dec-in',$3::bigint-1),('out-after',$3::bigint)) v(id,start)`,
  [first,Date.parse('2024-04-01T00:00:00+07:00'),Date.parse('2025-01-01T00:00:00+07:00')])
  const finished=Math.floor(Date.parse('2025-01-03T00:00:00+07:00')/1000)
  await db.query(`INSERT INTO ayn_office.pora_event_reports
    (workspace_id,event_id,results,evaluation,follow_up,author_mandate_id,updated_by,updated_at)
    VALUES ('native-office','dec-in','Synthetic','Synthetic','Synthetic','native-assistant-mandate','native-assistant-mandate',$1)`,[finished-100])
  await db.query(`UPDATE ayn_office.pora_event_reports SET status='final',version=2,updated_by='native-owner-mandate',updated_at=$1
    WHERE workspace_id='native-office' AND event_id='dec-in'`,[finished])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  const verify=async(subject?:string)=>subject===assistant?{subject,email:'assistant@example.invalid',expiresAt:expires}:undefined
  const worker=createPostgresStaging(verify,()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}}))
  const send=(extra='')=>worker.fetch(new Request(origin+annualPoraCoveragePath(workspace,assistant+'-mandate',2024,undefined,false,true)+extra,{
    headers:{'Cf-Access-Jwt-Assertion':assistant,Cookie:sessionCookie+'='+cookie(assistant)},
  }),{...env,AYN_HYPERDRIVE:{connectionString:'postgresql://fixture.invalid/staging'},ENABLE_POSTGRES_STAGING_V33:'true'})
  const response=await send()
  expect(response.status).toBe(200)
  const raw=await response.text()
  expect(raw).not.toMatch(/acceptedExpense|frozenApprovedBudgetIdr|native-secret|out-before|out-after|native-at-start/)
  const report=annualPoraBookResponse.parse(JSON.parse(raw))
  const pending={completedEvents:1,finalLpj:0,unverifiedLpj:1}
  const closed={completedEvents:1,finalLpj:1,unverifiedLpj:0}
  const empty={completedEvents:0,finalLpj:0,unverifiedLpj:0}
  expect(report.counts).toEqual({completedEvents:3,finalLpj:1,unverifiedLpj:2})
  expect(report.periodCounts?.monthly).toEqual([pending,empty,empty,pending,empty,empty,empty,empty,empty,empty,empty,closed])
  expect(report.periodCounts?.quarterly).toEqual([pending,pending,empty,closed])
  expect(report.events.every(e=>e.finance===null)).toBe(true)
  expect((await send('&periods=activity')).status).toBe(400)
})

it('seals LPJ only after the event ends and uses the exact seal for annual evidence and frozen finance',async()=>{
  const upcoming='native-approval-upcoming',ended='native-approval-ended'
  const now=Date.now()
  const year=new Date(now+25_200_000).getUTCFullYear()
  const eventStartsAt=Date.parse(year+'-01-01T00:00:00+07:00')
  await db.exec('RESET ROLE')
  try {
    await db.query(`INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,
      starts_at_ms,ends_at_ms,status,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      VALUES ($1,$2,'native-program','Upcoming','Fixture','Synthetic',$4,$5,'completed','native-owner-mandate','native-owner-mandate',1,1),
        ($1,$3,'native-program','Ended','Fixture','Synthetic',$4,$6,'completed','native-owner-mandate','native-owner-mandate',1,1)`,
    [workspace,upcoming,ended,eventStartsAt,now+3_600_000,eventStartsAt+1])
  } finally { await db.exec('SET ROLE ayn_staging_iam_agenda') }
  const ownerDb=scopePostgres(db,owner,cookie(owner),owner+'-mandate')
  const pa=postgresPoraReport(scopePostgres(db,assistant,cookie(assistant),assistant+'-mandate'))
  const manager=postgresPoraReport(ownerDb)
  const draft={version:0,results:'Synthetic',evaluation:'Synthetic',followUp:'Synthetic'}
  expect(await pa.save(upcoming,draft)).toBe('saved')
  expect(await pa.save(ended,draft)).toBe('saved')
  expect(await manager.get(upcoming)).toMatchObject({canApprove:false,finance:null})
  expect(await manager.approve(upcoming,1)).toBe('conflict')
  await expect(ownerDb.query(`UPDATE ayn_office.pora_event_reports SET status='final',version=2,updated_by=$2
    WHERE workspace_id='native-office' AND event_id=$1`,[upcoming,owner+'-mandate'])).rejects.toMatchObject({code:'23514'})
  expect(await manager.get(upcoming)).toMatchObject({report:{status:'draft',version:1},finance:null})

  expect(await manager.get(ended)).toMatchObject({canApprove:true})
  expect(await manager.approve(ended,1)).toBe('saved')
  const {rows:[seal]}=await ownerDb.query<{ms:number;seconds:number;snapshot:number;version:number}>(`
    SELECT r.finalized_at_ms::double precision AS ms,r.updated_at::double precision AS seconds,
      s.captured_at::double precision AS snapshot,s.report_version AS version
    FROM ayn_office.pora_event_reports r JOIN ayn_office.pora_report_finance_snapshots s USING (workspace_id,event_id)
    WHERE r.workspace_id='native-office' AND r.event_id=$1`,[ended])
  if(!seal)throw new Error("Expected a sealed report and finance snapshot")
  expect(seal.ms).toBeGreaterThanOrEqual(now)
  expect(seal.seconds).toBe(Math.floor(seal.ms/1000))
  expect(seal.snapshot).toBe(seal.seconds)
  expect(seal.version).toBe(2)
  expect(await manager.get(ended)).toMatchObject({finance:{capturedAt:new Date(seal.ms).toISOString()}})
  expect(await manager.approve(ended,1)).toBe('conflict')

  const before=await decode(await request({year,at:seal.ms-1,extra:'&evidence=finance'}))
  expect(before.events.find(e=>e.eventId===ended)).toMatchObject({lpj:'not_final_at_cutoff',reportVersion:null})
  const after=await decode(await request({year,at:seal.ms,extra:'&evidence=finance'}))
  expect(after.events.find(e=>e.eventId===ended)).toMatchObject({lpj:'final',reportVersion:2,finance:{
    state:'matches_current_book',capturedAt:new Date(seal.ms).toISOString(),
  }})
  expect(after.financeEvidence!.exactSnapshots).toBe(before.financeEvidence!.exactSnapshots+1)
  expect(after.events.find(e=>e.eventId===upcoming)).toMatchObject({lpj:'event_not_ended_at_cutoff'})
})

it('reconciles independent scoped Agenda and LPJ observation periods and distinguishes late changes after year close',async()=>{
  const starts=(d:string)=>Date.parse(d+'T00:00:00+07:00')
  const year=2022,first=starts('2022-01-01'),april=starts('2022-04-01'),close=starts('2023-01-01')
  const at=Math.max(Date.now(),close+86_400_000)+60_000, before=close-1000
  await db.exec('RESET ROLE')
  try {
    await db.query(`
      INSERT INTO ayn_office.agenda_entries (workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by)
      SELECT w,id,'native-owner',visibility,'Synthetic title','','',start_ms,start_ms+1,status,version,c_time,u_time,'native-owner'
      FROM (VALUES
        ('native-office','observed-first','office',$1::bigint,'scheduled',1,1::bigint,1::bigint),
        ('native-office','observed-added','office',$1::bigint,'scheduled',1,$3::bigint/1000,$3::bigint/1000),
        ('native-office','observed-edited','office',$2::bigint,'scheduled',2,1,$3::bigint/1000),
        ('native-office','observed-unknown','office',$3::bigint-1,'scheduled',2,1,$4::bigint/1000+1),
        ('native-office','observed-excluded-before','office',$1::bigint-1,'scheduled',1,1,1),
        ('native-office','observed-excluded-after','office',$3::bigint,'scheduled',1,1,1),
        ('native-office','observed-private','principal',$1::bigint,'scheduled',1,1,1),
        ('native-office','observed-cancelled','office',$1::bigint,'cancelled',1,1,1),
        ('native-other','observed-foreign','office',$1::bigint,'scheduled',1,1,1)
      ) fixture(w,id,visibility,start_ms,status,version,c_time,u_time)`,[first,april,close,at])
    await db.query(`INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,
      starts_at_ms,ends_at_ms,status,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      SELECT 'native-office',id,'native-program','Synthetic Event','','',ms,ms+1,'completed','native-owner-mandate','native-owner-mandate',1,1
      FROM (VALUES ('observed-pora-first',$1::bigint),('observed-pora-last',$2::bigint-1)) f(id,ms)`,[first,close])
    await db.query(`INSERT INTO ayn_office.pora_event_reports
      (workspace_id,event_id,results,evaluation,follow_up,author_mandate_id,updated_by,updated_at)
      VALUES ('native-office','observed-pora-last','Synthetic','Synthetic','Synthetic','native-assistant-mandate','native-assistant-mandate',1)`)
    await db.query(`UPDATE ayn_office.pora_event_reports SET status='final',version=2,updated_by='native-owner-mandate'
      WHERE workspace_id='native-office' AND event_id='observed-pora-last'`)
  } finally { await db.exec('SET ROLE ayn_staging_iam_agenda') }

  const observed=await decode(await request({actor:assistant,year,at,extra:'&periods=observed'}))
  expect(observed.counts).toEqual({completedEvents:2,finalLpj:1,unverifiedLpj:1})
  expect(observed.events.map(e=>[e.eventId,e.lpj])).toEqual([['observed-pora-first','missing'],['observed-pora-last','final']])
  expect(observed.observation).toMatchObject({
    checkedAt:new Date(at).toISOString(),yearClosesAt:new Date(close).toISOString(),period:'closed',
    kind:'current_rows_not_historical_snapshot',
    corrections:'current_changes_may_refresh_this_view_never_rewrite_sealed_archives',
    annual:{officeAgenda:4,agendaAddedAfterYearClose:1,agendaEditedAfterYearClose:1,agendaTimingUnknown:1,lpjFinalizedAfterYearClose:1},
  })
  const o=observed.observation!
  expect(o.monthly[0]).toMatchObject({officeAgenda:2,agendaAddedAfterYearClose:1})
  expect(o.quarterly.map(b=>b.officeAgenda)).toEqual([2,1,0,1])
  expect(o.monthly[3]).toMatchObject({agendaEditedAfterYearClose:1})
  expect(o.monthly[11]).toMatchObject({agendaTimingUnknown:1,lpjFinalizedAfterYearClose:1})
  expect(observed.periodCounts?.monthly[11]).toMatchObject({completedEvents:1,finalLpj:1})
  expect(JSON.stringify(o)).not.toMatch(/Synthetic title|observed-first|observed-private|acceptedExpense/)
  expect(annualPoraBookResponse.safeParse({...observed,observation:{...o,
    quarterly:[{...o.quarterly[0],officeAgenda:1},{...o.quarterly[1],officeAgenda:2},...o.quarterly.slice(2)],
  }}).success).toBe(false)

  const open=await decode(await request({actor:assistant,year,at:before,extra:'&periods=observed'}))
  expect(open.observation).toMatchObject({period:'open',annual:{officeAgenda:4,agendaAddedAfterYearClose:0,
    agendaEditedAfterYearClose:0,agendaTimingUnknown:3,lpjFinalizedAfterYearClose:0}})
  expect(open.events.find(e=>e.eventId==='observed-pora-last')).toMatchObject({lpj:'event_not_ended_at_cutoff'})
  const compatibility=await decode(await request({actor:assistant,year,at,extra:'&periods=activity'}))
  expect(compatibility.observation).toBeUndefined()
  expect(compatibility.periodCounts).toEqual(observed.periodCounts)
  expect((await request({actor:other,year,at,extra:'&periods=observed'})).status).toBe(404)
})
