import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll,beforeAll,expect,it } from 'vitest'

const migrations=[
  '0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda','0009_staging_iam_agenda_role',
  '0011_staging_delegation_role','0018_pora_report_metadata','0022_staging_request_scope','0023_staging_pora_scoped',
  '0026_finance_cash_ledger','0029_finance_reimbursements','0030_finance_proofs','0039_annual_cash_classification','0044_annual_cash_classification_preview',
]
const people={owner:'1',treasurer:'2',assistant:'3',outsider:'4'} as const
type Person=keyof typeof people
const token=(person:Person)=>people[person].repeat(64)
const digest='1'.repeat(64)
let db:PGlite

beforeAll(async()=>{
  db=new PGlite()
  for(const file of migrations)await db.exec(await readFile(new URL('../../database/postgres/'+file+'.sql',import.meta.url),'utf8'))
  const expires=Math.floor(Date.now()/1000)+3600
  await db.exec("SET search_path=ayn_office,pg_catalog; INSERT INTO workspaces VALUES ('fixture-office','Office'),('fixture-other','Other');")
  for(const person of Object.keys(people) as Person[]){
    await db.query('INSERT INTO identities VALUES ($1,$2,1)',[person,person+'@example.invalid'])
    await db.query('INSERT INTO sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
      [createHash('sha256').update(token(person)).digest('hex'),person,expires])
  }
  await db.query(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
    ('owner-mandate','owner','fixture-office','owner',NULL,1,$1),
    ('treasurer-mandate','treasurer','fixture-office','treasurer','owner-mandate',1,$1),
    ('assistant-mandate','assistant','fixture-office','assistant','owner-mandate',1,$1),
    ('outsider-mandate','outsider','fixture-other','owner',NULL,1,$1)`,[expires])
  await db.exec(`
    INSERT INTO pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      VALUES ('fixture-office','program','PORA','Fixture','owner-mandate','owner-mandate',1,1);
    INSERT INTO pora_events(workspace_id,id,program_id,name,description,venue,
      starts_at_ms,ends_at_ms,status,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      VALUES ('fixture-office','event','program','Event','Fixture','Synthetic',10000,20000,'completed','owner-mandate','owner-mandate',1,1);
    INSERT INTO finance_entries
      (workspace_id,id,event_id,amount_idr,direction,occurred_on,memo,submitted_by,updated_by,status,note,updated_at,book_kind,personal_subject)
    SELECT 'fixture-office',id,event_id,amount,direction,d::date,'Same memo','treasurer-mandate','owner-mandate',status,'Fixture',1,book,subject
    FROM (VALUES
      ('out',NULL,100,'expense','2026-02-01','approved','organization',NULL),
      ('out-without-proof',NULL,100,'expense','2026-02-01','reconciled','organization',NULL),
      ('in','event',100,'income','2026-02-01','reconciled','organization',NULL),
      ('other-same-amount','event',100,'income','2026-02-01','reconciled','organization',NULL),
      ('previously-classified','event',100,'income','2026-02-01','reconciled','organization',NULL),
      ('wrong-date','event',100,'income','2026-02-02','reconciled','organization',NULL),
      ('wrong-book',NULL,100,'income','2026-02-01','reconciled','organization',NULL),
      ('pending','event',100,'income','2026-02-01','pending','organization',NULL),
      ('wrong-amount','event',101,'income','2026-02-01','reconciled','organization',NULL),
      ('personal',NULL,100,'income','2026-02-01','reconciled','personal','owner')
    ) AS v(id,event_id,amount,direction,d,status,book,subject);
    INSERT INTO finance_entries
      (workspace_id,id,amount_idr,direction,occurred_on,memo,submitted_by,updated_by,status,note,updated_at)
    VALUES ('fixture-other','foreign',100,'income','2026-02-01','Other','outsider-mandate','outsider-mandate','reconciled','Fixture',1);
    INSERT INTO finance_annual_cash_classifications VALUES
      ('fixture-office','previously-classified',1,'external',NULL,NULL,'prior-evidence','owner-mandate',1000);
  `)
  await db.query("SELECT set_config('ayn.subject','treasurer',false),set_config('ayn.session_token',$1,false),set_config('ayn.mandate','treasurer-mandate',false)",[token('treasurer')])
  await db.query(`INSERT INTO finance_proofs VALUES
    ('fixture-office','out','treasurer-mandate','fixture.pdf','application/pdf',1,$1,'finance/11111111-1111-1111-1111-111111111111',1)`,[digest])
  await db.exec("UPDATE finance_entries SET status='reconciled',version=2 WHERE workspace_id='fixture-office' AND id='out'; SET ROLE ayn_staging_iam_agenda")
},30_000)
afterAll(async()=>{await db?.close()})

async function preview(options: { who?:Person; workspace?:string; out?:string; outVersion?:number;
  income?:string; inVersion?:number; proof?:string; sessionIdentity?:Person; mandate?:string }={}){
  const {who='owner',workspace='fixture-office',out='out',outVersion=2,income='in',inVersion=1,
    proof=digest,sessionIdentity=who,mandate=who+'-mandate'}=options
  return db.transaction(async tx=>{
    await tx.query("SELECT set_config('ayn.subject',$1,true),set_config('ayn.session_token',$2,true),set_config('ayn.mandate',$3,true)",
      [who,token(sessionIdentity),mandate])
    const result=await tx.query<{state:string|null}>('SELECT ayn_office.staging_cash_pair_preview($1,$2,$3,$4,$5,$6) AS state',
      [workspace,out,outVersion,income,inVersion,proof])
    return result.rows[0]?.state
  })
}

it('checks only named current legs and represents a matching expense attachment as review-only rather than bank proof',async()=>{
  expect(await preview()).toBe('review_only_source_not_verified')
  expect(await preview({who:'treasurer',income:'other-same-amount'})).toBe('review_only_source_not_verified')
  expect(await preview({income:''})).toBeNull()
  expect(await preview({outVersion:1})).toBe('stale_entry_version')
  expect(await preview({proof:'2'.repeat(64)})).toBe('expense_evidence_missing_or_distinct')
  expect(await preview({out:'out-without-proof',outVersion:1})).toBe('expense_evidence_missing_or_distinct')
  expect(await preview({income:'previously-classified'})).toBe('classification_already_exists')
  for(const income of ['wrong-date','wrong-book','pending','wrong-amount']) {
    expect(await preview({income})).toBe('unsupported_pair_shape')
  }
})

it('does not disclose or mutate classifications for foreign workspaces, restricted roles, forged sessions, or personal postings',async()=>{
  for(const options of [
    {who:'assistant'},{who:'outsider'},{sessionIdentity:'treasurer'},{mandate:'treasurer-mandate'},
    {income:'foreign'},{income:'personal'},{workspace:'fixture-other'},
  ] as const)expect(await preview(options)).toBeNull()
  expect((await db.query<{allowed:boolean}>(
    "SELECT has_table_privilege(current_user,'ayn_office.finance_annual_cash_classifications','INSERT') AS allowed")).rows[0]?.allowed).toBe(false)
  await db.exec('RESET ROLE')
  expect((await db.query<{entry_id:string}>(
    "SELECT entry_id FROM ayn_office.finance_annual_cash_classifications ORDER BY entry_id")).rows).toEqual([{entry_id:'previously-classified'}])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
})
