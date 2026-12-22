import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {hashToken} from '../../apps/api/src/access/repository'
import {annualCashRoutes} from '../../apps/api/src/analytics/annual-cash-routes'
import {annualCashPath,annualCashResponse} from '../../packages/contracts/src/annual-cash'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {scopePostgres} from '../../apps/api/src/postgres/request-scope'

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
    INSERT INTO ayn_office.access_events VALUES ('fixture-office','event','Event') ON CONFLICT DO NOTHING;
    INSERT INTO ayn_office.access_divisions VALUES ('fixture-office','event','fixture-division','Division');
    INSERT INTO ayn_office.finance_entries
      (workspace_id,id,event_id,division_id,amount_idr,direction,occurred_on,memo,submitted_by,updated_by,status,note,updated_at)
    SELECT 'fixture-office',id,event_id,division_id,amount,direction,posting::date,'Fixture review',
      'treasurer-mandate','owner-mandate','reconciled','Reconciled fixture',1
    FROM (VALUES
      ('diag-date-out',NULL,NULL,50,'expense','2029-02-01'),
      ('diag-date-in','event',NULL,50,'income','2029-02-02'),
      ('diag-division-out','event','fixture-division',60,'expense','2029-02-01'),
      ('diag-division-in',NULL,NULL,60,'income','2029-02-01'),
      ('diag-evidence-out',NULL,NULL,70,'expense','2029-02-01'),
      ('diag-evidence-in','event',NULL,70,'income','2029-02-01'),
      ('diag-cross-out',NULL,NULL,80,'expense','2029-12-31'),
      ('diag-cross-in','event',NULL,80,'income','2030-01-01'),
      ('diag-good-out',NULL,NULL,90,'expense','2029-02-01'),
      ('diag-good-in','event',NULL,90,'income','2029-02-01')
    ) v(id,event_id,division_id,amount,direction,posting);
    INSERT INTO ayn_office.finance_annual_cash_classifications
    SELECT 'fixture-office',entry,1,'internal_transfer',counterpart,1,evidence,'owner-mandate',1000
    FROM (VALUES
      ('diag-date-out','diag-date-in','fixture-date'),
      ('diag-date-in','diag-date-out','fixture-date'),
      ('diag-division-out','diag-division-in','fixture-division'),
      ('diag-division-in','diag-division-out','fixture-division'),
      ('diag-evidence-out','diag-evidence-in','fixture-evidence-1'),
      ('diag-evidence-in','diag-evidence-out','fixture-evidence-2'),
      ('diag-cross-out','diag-cross-in','fixture-cross'),
      ('diag-cross-in','diag-cross-out','fixture-cross'),
      ('diag-good-out','diag-good-in','fixture-good'),
      ('diag-good-in','diag-good-out','fixture-good')
    ) v(entry,counterpart,evidence);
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

const origin='https://ayn-cash.example.invalid'
async function request({
  who='owner',mandate=who+'-mandate',requested=workspace,year=2026,token=who?cookie(who):undefined,
  enabled=true,mode='development',extra='',fail=false,method='GET',
}:{
  who?:Person|null;mandate?:string;requested?:string;year?:number;token?:string;
  enabled?:boolean;mode?:string;extra?:string;fail?:boolean;method?:string;
}={}) {
  const verify=async (subject?:string)=>subject&&Object.hasOwn(people,subject)
    ?{subject,email:subject+'@example.invalid',expiresAt:expires}:undefined
  const router=annualCashRoutes(verify,(_env,mandateId)=>{
    if(!enabled||fail)throw new Error('read-protected-evidence-key')
    return scopePostgres(db,who??'',token,mandateId)
  },enabled?()=>true:undefined)
  const headers=new Headers()
  if(who)headers.set('Cf-Access-Jwt-Assertion',who)
  if(token)headers.set('Cookie',sessionCookie+'='+token)
  return router.fetch(new Request(origin+annualCashPath(mandate,requested,year)+extra,{method,headers}),
    {APP_MODE:mode,ACCESS_TEAM_DOMAIN:'ayn-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)})
}
it('serves current scoped cash without proof details or lossy IDR coercion',async()=>{
  const reply=await request({who:'treasurer',year:2028})
  expect(reply.status).toBe(200)
  expect(reply.headers.get('cache-control')).toContain('no-store')
  expect(reply.headers.get('x-content-type-options')).toBe('nosniff')
  const cash=annualCashResponse.parse(await reply.json())
  expect(cash).toMatchObject({
    gross:{income:'9008000000000001'},external:{income:'9008000000000001'},
  })
  expect(JSON.stringify(cash)).not.toMatch(/evidence-large|fixture-office|treasurer|big-1/)
  const unknown=await request({year:2027})
  expect(unknown.status).toBe(200)
  expect(annualCashResponse.parse(await unknown.json())).toMatchObject({
    gross:{income:'175',expense:'125'},external:null,coverage:{state:'external_total_withheld'},
  })
},45000)

it('is default off, keeps exact scope and roles, and sanitizes errors',async()=>{
  for(const options of [
    {enabled:false},{mode:'production'},{who:'assistant'},{who:'outsider'},
    {requested:'fixture-other'},{mandate:'treasurer-mandate'},{token:cookie('treasurer')},{method:'POST'},
  ] as const)expect((await request(options)).status).toBe(404)
  expect((await request({who:null})).status).toBe(401)
  expect((await request({extra:'&year=2027'})).status).toBe(400)
  expect((await request({extra:'&proof=true'})).status).toBe(400)
  const failure=await request({fail:true})
  expect(failure.status).toBe(503)
  expect(await failure.json()).toEqual({error:{code:'unavailable'}})
})

it('holds external totals for unsupported pairs and exposes exact scoped reason counts only when requested',async()=>{
  const year=2029,extra='&includeReconciliation=yes'
  const response=await request({year,extra})
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toContain('no-store')
  const report=annualCashResponse.parse(await response.json())
  expect(report).toMatchObject({
    gross:{income:'270',expense:'350',netMovement:'-80'},external:null,
    coverage:{posted:'9',external:'0',verifiedTransferPairs:'1',invalidTransferLegs:'7'},
    reconciliation:{basis:'invalid_internal_transfer_legs_current_cohort',counterpartNotCurrent:'1',conflictingEvidence:'2',unsupportedShape:'4'},
  })
  expect(JSON.stringify(report)).not.toMatch(/diag-date|fixture-evidence|treasurer-mandate/)
  const defaultReport=annualCashResponse.parse(await (await request({year})).json())
  expect(defaultReport).not.toHaveProperty('reconciliation')
  const next=annualCashResponse.parse(await (await request({year:2030,extra})).json())
  expect(next).toMatchObject({external:null,coverage:{invalidTransferLegs:'1'},
    reconciliation:{counterpartNotCurrent:'1',conflictingEvidence:'0',unsupportedShape:'0'}})
  expect((await request({year,extra,who:'assistant'})).status).toBe(404)
  expect((await request({year,extra:extra+extra})).status).toBe(400)
  expect(annualCashResponse.safeParse({...report,reconciliation:{...report.reconciliation,
    counterpartNotCurrent:'99'}}).success).toBe(false)
},45000)
