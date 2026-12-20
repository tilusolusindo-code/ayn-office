import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { hashToken } from '../../apps/api/src/access/repository'
import { reviewAnnualPoraFinanceFixture } from '../../apps/api/src/analytics/annual-pora-finance-fixture'

const migrations = [
  '0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda','0009_staging_iam_agenda_role',
  '0011_staging_delegation_role','0018_pora_report_metadata','0022_staging_request_scope','0023_staging_pora_scoped','0026_finance_cash_ledger',
  '0027_finance_budgets','0028_pora_finance_snapshot',
]
const workspace='fixture-office'
const owner='fixture-owner',assistant='fixture-assistant',other='fixture-other-owner'
const expires=Math.floor(Date.now()/1000)+3600
const cookie=(p:string)=> (p===owner?'1':p===assistant?'2':'3').repeat(64)
const reviewCutoff=Date.parse('2027-01-03T00:00:00.000Z')
const finalAt=Math.floor(Date.parse('2026-10-01T00:00:00.000Z')/1000)
const eventStart=Date.parse('2025-12-31T17:00:00.000Z')
const mint='fixture-at-start', changed='fixture-after-audit', missing='fixture-no-lpj', foreignWorkspace='fixture-other'
let db:PGlite

async function read(actor:string,requested=workspace,token=cookie(actor),at=reviewCutoff,year=2026) {
  return db.transaction(async tx=>{
    await tx.query("SELECT set_config('ayn.subject',$1,true),set_config('ayn.mandate',$2,true),set_config('ayn.session_token',$3,true)",
      [actor,actor+'-mandate',token])
    return reviewAnnualPoraFinanceFixture(tx,requested,year,at)
  })
}

beforeAll(async()=>{
  db=new PGlite()
  for (const m of migrations)
    await db.exec(await readFile(new URL('../../database/postgres/'+m+'.sql',import.meta.url),'utf8'))
  await db.exec(`
    INSERT INTO ayn_office.workspaces VALUES ('fixture-office','PORA'),('fixture-other','Different workspace');
    INSERT INTO ayn_office.identities VALUES ('fixture-owner','owner@example.invalid',1),
      ('fixture-assistant','assistant@example.invalid',1),('fixture-other-owner','other@example.invalid',1);
  `)
  for (const p of [owner,assistant,other]) await db.query(
    'INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
    [await hashToken(cookie(p)),p,expires])
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
    ('fixture-owner-mandate','fixture-owner','fixture-office','owner',NULL,1,$1),
    ('fixture-assistant-mandate','fixture-assistant','fixture-office','assistant','fixture-owner-mandate',1,$1),
    ('fixture-other-owner-mandate','fixture-other-owner','fixture-other','owner',NULL,1,$1)`,[expires])
  await db.exec(`INSERT INTO ayn_office.pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
    VALUES ('fixture-office','fixture-program','PORA','Fixture','fixture-owner-mandate','fixture-owner-mandate',1,1),
      ('fixture-other','fixture-other-program','PORA other','Fixture','fixture-other-owner-mandate','fixture-other-owner-mandate',1,1)`)
  for (const [w,p,m,id,start] of [
    [workspace,'fixture-program',owner,mint,eventStart],
    [workspace,'fixture-program',owner,changed,eventStart+86_400_000],
    [workspace,'fixture-program',owner,missing,eventStart+172_800_000],
    [workspace,'fixture-program',owner,'fixture-before',eventStart-1],
    [workspace,'fixture-program',owner,'fixture-excluded-next-year',Date.parse('2026-12-31T17:00:00.000Z')],
    [foreignWorkspace,'fixture-other-program',other,mint,eventStart],
  ] as const) {
    await db.query(`INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,
      starts_at_ms,ends_at_ms,status,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      VALUES ($1,$2,$3,'Event','Fixture','Synthetic',$4,$5,'completed',$6,$6,1,1)`,
    [w,id,p,start,start+3_600_000,m+'-mandate'])
  }

  await db.exec(`INSERT INTO ayn_office.finance_budget_lines
    (workspace_id,id,event_id,label,quantity,unit_price_idr,submitted_by,updated_by,status,updated_at)
    VALUES ('fixture-office','fixture-approved-rab','fixture-at-start','Fixture',100000,10000000,
      'fixture-assistant-mandate','fixture-owner-mandate','approved',1),
      ('fixture-office','fixture-pending-rab','fixture-at-start','Pending',1,99999,
      'fixture-assistant-mandate','fixture-assistant-mandate','pending',1)`)
  await db.exec(`INSERT INTO ayn_office.finance_entries
    (workspace_id,id,event_id,amount_idr,direction,occurred_on,memo,submitted_by,updated_by,status,note,updated_at)
    VALUES ('fixture-office','fixture-income','fixture-at-start',110,'income','2026-01-01','Fixture',
        'fixture-assistant-mandate','fixture-owner-mandate','approved','',1),
      ('fixture-office','fixture-expense','fixture-at-start',70,'expense','2026-01-01','Fixture',
        'fixture-assistant-mandate','fixture-owner-mandate','reconciled','Fixture',1),
      ('fixture-office','fixture-pending','fixture-at-start',1000,'expense','2026-01-01','Fixture',
        'fixture-assistant-mandate','fixture-assistant-mandate','pending','',1),
      ('fixture-office','fixture-other-first','fixture-after-audit',15,'expense','2026-01-02','Fixture',
        'fixture-assistant-mandate','fixture-owner-mandate','approved','',1),
      ('fixture-other','fixture-secret','fixture-at-start',99999,'expense','2026-01-01','Fixture',
        'fixture-other-owner-mandate','fixture-other-owner-mandate','approved','',1)`)

  // Finalize through the native trigger rather than manufacturing money snapshots.
  for (const id of [mint,changed]) {
    await db.query(`INSERT INTO ayn_office.pora_event_reports
      (workspace_id,event_id,results,evaluation,follow_up,author_mandate_id,updated_by,updated_at)
      VALUES ('fixture-office',$1,'Synthetic','Synthetic','Synthetic','fixture-assistant-mandate','fixture-assistant-mandate',$2)`,
    [id,finalAt-100])
    await db.query(`UPDATE ayn_office.pora_event_reports
      SET status='final',version=2,updated_by='fixture-owner-mandate',updated_at=$2
      WHERE workspace_id='fixture-office' AND event_id=$1`,[id,finalAt])
  }
  await db.query(`INSERT INTO ayn_office.finance_entries
    (workspace_id,id,event_id,amount_idr,direction,occurred_on,memo,submitted_by,updated_by,status,updated_at)
    VALUES ('fixture-office','fixture-late-book','fixture-after-audit',45,'expense','2026-11-01','Fixture',
      'fixture-assistant-mandate','fixture-owner-mandate','approved',$1)`,[finalAt+500])
  // Upgrade only after the historical LPJs are sealed at their original fixture times.
  await db.exec(await readFile(new URL('../../database/postgres/0048_pora_report_finalized_at_ms.sql',import.meta.url),'utf8'))
  await db.exec('SET ROLE ayn_staging_iam_agenda')
},20_000)
afterAll(async()=>{ await db?.close() })

it('shows half-open WIB event counts and owner-only frozen vs current book; withholds unsafe annual sums',async()=>{
  const report=await read(owner)
  expect(report).toMatchObject({
    synthetic:true, timezone:'Asia/Jakarta', coverage:'lpj_incomplete',
    from:'2026-01-01',toExclusive:'2027-01-01',counts:{completedEvents:3,finalLpj:2,unverifiedLpj:1},
    annualCash:{state:'withheld'},
  })
  expect(report?.events.map(e=>e.eventId)).toEqual([mint,changed,missing])
  expect(report?.events[0]).toMatchObject({lpj:'final',reportVersion:2,finance:{
    state:'matches_current_book', deltas:[],
    frozen:{approvedBudget:'1000000000000',acceptedIncome:'110',acceptedExpense:'70',reconciledExpense:'70'},
  }})
  expect(report?.events[1]).toMatchObject({lpj:'final',finance:{
    state:'differs_from_current_book',frozen:{acceptedExpense:'15'},observed:{acceptedExpense:'60'},deltas:['acceptedExpense'],
  }})
  expect(report?.events[2]).toMatchObject({lpj:'missing',finance:{state:'missing_eligible_snapshot'}})
})

it('retains PA event counts but omits every amount; denies invalid session and cross-workspace selection',async()=>{
  expect(await read(assistant)).toMatchObject({annualCash:null,counts:{completedEvents:3,finalLpj:2},events:[
    {eventId:mint,finance:null},{eventId:changed,finance:null},{eventId:missing,finance:null},
  ]})
  expect(await read(other,workspace)).toBeNull()
  expect(await read(owner,foreignWorkspace)).toBeNull()
  expect(await read(assistant,workspace,cookie(owner))).toBeNull()
  expect(await read(owner,'non-fixture')).toBeNull()
})

it('does not publish later LPJ evidence as of the reviewed time; closed empty periods are not zero cash',async()=>{
  const earlier=await read(owner,workspace,cookie(owner),(finalAt-1)*1000)
  expect(earlier).toMatchObject({coverage:'period_open',counts:{completedEvents:3,finalLpj:0,unverifiedLpj:3}})
  expect(earlier?.events[0]).toMatchObject({lpj:'not_final_at_cutoff',reportVersion:null,finance:{state:'missing_eligible_snapshot'}})
  expect(await read(owner,workspace,cookie(owner),reviewCutoff,2024)).toMatchObject({
    coverage:'no_eligible_events',events:[],annualCash:{state:'withheld'},
  })
})
