import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {hashToken} from '../../apps/api/src/access/repository'
import {postgresAnnualCash} from '../../apps/api/src/analytics/postgres-annual-cash'

const migrations=[
  '0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda','0009_staging_iam_agenda_role',
  '0011_staging_delegation_role','0018_pora_report_metadata','0022_staging_request_scope','0023_staging_pora_scoped','0026_finance_cash_ledger',
  '0039_annual_cash_classification',
]
const workspace='fixture-office'
const people={owner:'1',treasurer:'2',assistant:'3',outsider:'4'} as const
type Person=keyof typeof people
const cookie=(actor:Person)=>people[actor].repeat(64)
const expires=Math.floor(Date.now()/1000)+3600
let db:PGlite
const balances=(actor:Person,year:number,requested=workspace,token=cookie(actor))=>db.transaction(async tx=>{
  await tx.query("SELECT set_config('ayn.subject',$1,true),set_config('ayn.mandate',$2,true),set_config('ayn.session_token',$3,true)",
    [actor,actor+'-mandate',token])
  return postgresAnnualCash(tx,requested,year)
})

beforeAll(async()=>{
  db=new PGlite()
  for(const f of migrations)await db.exec(await readFile(new URL('../../database/postgres/'+f+'.sql',import.meta.url),'utf8'))
  await db.exec("INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Office'),('fixture-other','Other');")
  for(const who of Object.keys(people) as Person[]){
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[who,who+'@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
      [await hashToken(cookie(who)),who,expires])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
    ('owner-mandate','owner','fixture-office','owner',NULL,1,$1),
    ('treasurer-mandate','treasurer','fixture-office','treasurer','owner-mandate',1,$1),
    ('assistant-mandate','assistant','fixture-office','assistant','owner-mandate',1,$1),
    ('outsider-mandate','outsider','fixture-other','owner',NULL,1,$1)`,[expires])
  await db.exec(`
    INSERT INTO ayn_office.pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      VALUES ('fixture-office','program','PORA','Fixture','owner-mandate','owner-mandate',1,1);
    INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,
      starts_at_ms,ends_at_ms,status,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      VALUES ('fixture-office','event','program','Event','Fixture','Synthetic',10000,20000,'completed','owner-mandate','owner-mandate',1,1);
    INSERT INTO ayn_office.finance_entries
      (workspace_id,id,event_id,amount_idr,direction,occurred_on,memo,submitted_by,updated_by,status,note,updated_at,kind,paid_on,book_kind,personal_subject)
    SELECT 'fixture-office',id,event_id,amount,direction,d::date,'Same synthetic memo','treasurer-mandate','owner-mandate',status,'Fixture',1,kind,
      paid::date,book,subject
    FROM (VALUES
      ('income',NULL,90,'income','2026-01-01','approved','general',NULL,'organization',NULL),
      ('reimbursement','event',20,'expense','2025-12-31','reconciled','reimbursement','2026-01-01','organization',NULL),
      ('transfer-out',NULL,100,'expense','2026-02-01','reconciled','general',NULL,'organization',NULL),
      ('transfer-in','event',100,'income','2026-02-01','reconciled','general',NULL,'organization',NULL),
      ('pending','event',5000,'income','2026-02-01','pending','general',NULL,'organization',NULL),
      ('unpaid-reimbursement','event',8000,'expense','2026-02-01','approved','reimbursement',NULL,'organization',NULL),
      ('merchandise',NULL,9000,'income','2026-02-01','approved','general',NULL,'merchandise',NULL),
      ('private',NULL,9500,'income','2026-02-01','reconciled','general',NULL,'personal','owner'),
      ('same-memo-out',NULL,77,'expense','2027-01-01','reconciled','general',NULL,'organization',NULL),
      ('same-memo-in','event',77,'income','2027-01-01','reconciled','general',NULL,'organization',NULL),
      ('bad-out',NULL,48,'expense','2027-02-01','reconciled','general',NULL,'organization',NULL),
      ('bad-in','event',48,'income','2027-02-01','reconciled','general',NULL,'organization',NULL),
      ('bad-reviewer',NULL,50,'income','2027-02-01','approved','general',NULL,'organization',NULL)
    ) v(id,event_id,amount,direction,d,status,kind,paid,book,subject);
    INSERT INTO ayn_office.finance_entries
      (workspace_id,id,direction,amount_idr,occurred_on,memo,submitted_by,updated_by,status,updated_at)
      VALUES('fixture-other','foreign','income',12500,'2026-01-01','Private workspace','outsider-mandate','outsider-mandate','approved',1);
    INSERT INTO ayn_office.finance_annual_cash_classifications VALUES
      ('fixture-office','income',1,'external',NULL,NULL,'evidence-income','treasurer-mandate',1000),
      ('fixture-office','reimbursement',1,'external',NULL,NULL,'evidence-refund','owner-mandate',1000),
      ('fixture-office','transfer-out',1,'internal_transfer','transfer-in',1,'paired-evidence','owner-mandate',1000),
      ('fixture-office','transfer-in',1,'internal_transfer','transfer-out',1,'paired-evidence','owner-mandate',1000),
      ('fixture-office','bad-out',1,'internal_transfer','bad-in',1,'different-evidence-1','owner-mandate',1000),
      ('fixture-office','bad-in',1,'internal_transfer','bad-out',1,'different-evidence-2','owner-mandate',1000),
      ('fixture-office','bad-reviewer',1,'external',NULL,NULL,'evidence-invalid','assistant-mandate',1000),
      ('fixture-other','foreign',1,'external',NULL,NULL,'evidence-foreign','outsider-mandate',1000);

    INSERT INTO ayn_office.finance_entries
      (workspace_id,id,direction,amount_idr,occurred_on,memo,submitted_by,updated_by,status,updated_at)
    SELECT 'fixture-office','big-'||i,'income',CASE WHEN i=9009 THEN 1 ELSE 1000000000000 END,
      '2028-01-01','Synthetic','treasurer-mandate','owner-mandate','approved',1 FROM generate_series(1,9009) i;
    INSERT INTO ayn_office.finance_annual_cash_classifications
    SELECT workspace_id,id,version,'external',NULL,NULL,'evidence-large','owner-mandate',1000
    FROM ayn_office.finance_entries WHERE id LIKE 'big-%';
    SET ROLE ayn_staging_iam_agenda;
  `)
},30000)
afterAll(()=>db?.close())

it('keeps gross postings and removes both verified internal legs from external activity once',async()=>{
  const result=await balances('owner',2026)
  expect(result).toMatchObject({
    gross:{income:'190',expense:'120',netMovement:'70'},
    external:{income:'90',expense:'20',netMovement:'70',removedPairedTransferVolume:'100'},
    coverage:{state:'classified_current_postings',posted:'4',external:'2',verifiedTransferPairs:'1'},
  })
  expect(await balances('treasurer',2026)).toEqual(result)
})

it('refuses external totals from memo/amount coincidences, mismatched pair evidence or invalid reviewer authority',async()=>{
  expect(await balances('owner',2027)).toMatchObject({
    gross:{income:'175',expense:'125',netMovement:'50'},external:null,
    coverage:{state:'external_total_withheld',posted:'5',missingClassification:'3',invalidTransferLegs:'2'},
  })
  expect(await balances('owner',2025)).toMatchObject({
    external:null,coverage:{state:'no_postings',posted:'0'},
  })
})

it('keeps IDR decimal precision past the safe JavaScript integer limit and denies wrong scoped mandates',async()=>{
  expect(await balances('owner',2028)).toMatchObject({
    gross:{income:'9008000000000001'},external:{income:'9008000000000001',netMovement:'9008000000000001'},
  })
  expect(await balances('assistant',2026)).toBeNull()
  expect(await balances('outsider',2026)).toBeNull()
  expect(await balances('owner',2026,'fixture-other')).toBeNull()
  expect(await balances('owner',2026,workspace,cookie('treasurer'))).toBeNull()
  await expect(db.query("UPDATE ayn_office.finance_annual_cash_classifications SET evidence_ref='mutated-value'"))
    .rejects.toMatchObject({code:'42501'})
},45_000)
