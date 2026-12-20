import type { QueryClient } from '../access/postgres-delegation'

type Money = { approvedBudget: string; acceptedIncome: string; acceptedExpense: string; reconciledExpense: string }
type Snapshot = Money & { version: number; capturedAtSeconds: number }
type Row = {
  role: 'owner' | 'assistant'
  events: {
    id: string
    program: string
    endMs: number
    reportStatus: 'draft' | 'final' | null
    reportVersion: number | null
    reportAtSeconds: number | null
    snapshot: Snapshot | null
    observedBook: Money | null
  }[]
}

const sql = `WITH reader AS (
  SELECT workspace_id,role FROM ayn_office.staging_actor()
  WHERE workspace_id=$1 AND role IN ('owner','assistant') AND event_id IS NULL AND division_id IS NULL
)
SELECT a.role,COALESCE((
  SELECT jsonb_agg(jsonb_build_object(
    'id',e.id,'program',e.program_id,'endMs',e.ends_at_ms,
    'reportStatus',r.status,'reportVersion',r.version,'reportAtSeconds',r.updated_at,
    'snapshot',CASE WHEN f.event_id IS NOT NULL THEN jsonb_build_object(
      'version',f.report_version,'capturedAtSeconds',f.captured_at,
      'approvedBudget',f.approved_budget::text,'acceptedIncome',f.accepted_income::text,
      'acceptedExpense',f.accepted_expense::text,'reconciledExpense',f.reconciled_expense::text
    ) END,
    'observedBook',CASE WHEN f.event_id IS NOT NULL AND r.status='final'
      AND f.report_version=r.version AND f.captured_at=r.updated_at AND f.captured_at<=$4
    THEN jsonb_build_object(
      'approvedBudget',COALESCE((
        SELECT sum(b.quantity::numeric*b.unit_price_idr) FROM ayn_office.finance_budget_lines b
        WHERE b.workspace_id=e.workspace_id AND b.event_id=e.id AND b.status='approved'
      ),0)::text,
      'acceptedIncome',book.income,'acceptedExpense',book.expense,'reconciledExpense',book.reconciled
    ) END
  ) ORDER BY e.starts_at_ms,e.id COLLATE "C")
  FROM ayn_office.pora_events e
  LEFT JOIN ayn_office.pora_event_reports r ON r.workspace_id=e.workspace_id AND r.event_id=e.id
  LEFT JOIN ayn_office.pora_report_finance_snapshots f
    ON a.role='owner' AND f.workspace_id=e.workspace_id AND f.event_id=e.id
  LEFT JOIN LATERAL (
    SELECT COALESCE(sum(x.amount_idr) FILTER(WHERE x.direction='income'),0)::text AS income,
      COALESCE(sum(x.amount_idr) FILTER(WHERE x.direction='expense'),0)::text AS expense,
      COALESCE(sum(x.amount_idr) FILTER(WHERE x.direction='expense' AND x.status='reconciled'),0)::text AS reconciled
    FROM ayn_office.finance_posted_entries x
    WHERE a.role='owner' AND f.event_id IS NOT NULL AND x.workspace_id=e.workspace_id
      AND x.event_id=e.id AND x.book_kind='organization'
  ) book ON true
  WHERE e.workspace_id=a.workspace_id AND e.status='completed' AND e.starts_at_ms>=$2 AND e.starts_at_ms<$3
),'[]'::jsonb) AS events FROM reader a`

const dateWib=(date:string)=>Date.parse(date+'T00:00:00+07:00')
const isFixture=(value:string)=>/^fixture-[a-z0-9-]{1,60}$/.test(value)
/** Rehearsal over native PORA/RAB/books/LPJ with existing scoped RLS. The caller
 * sets the verified staging actor in a disposable transaction and supplies the
 * trusted review cutoff. The event census and observed book are current; the
 * cutoff gates frozen LPJ evidence, not a historical ledger or point-in-time
 * rewrite. Do not mount on a Worker or read live data through this helper. */
export async function reviewAnnualPoraFinanceFixture(
  db: QueryClient, workspace: string, year: number, checkedAtMs: number,
) {
  if (!isFixture(workspace) || !Number.isInteger(year) || year<2000 || year>2098
    || !Number.isSafeInteger(checkedAtMs) || checkedAtMs<0 || checkedAtMs>8_640_000_000_000_000) return null
  const from=year+'-01-01', toExclusive=(year+1)+'-01-01'
  const { rows }=await db.query<Row>(sql,[workspace,dateWib(from),dateWib(toExclusive),Math.floor(checkedAtMs/1000)])
  const row=rows[0]
  if (!row) return null
  const events=row.events.map(e=>{
    const reportAtMs=(e.reportAtSeconds??0)*1000
    const lpj=e.endMs>checkedAtMs ? 'event_not_ended_at_cutoff' : e.reportStatus==='final' && reportAtMs>=e.endMs && reportAtMs<=checkedAtMs
      ? 'final' : e.reportStatus==='final' && reportAtMs>checkedAtMs ? 'not_final_at_cutoff'
      : e.reportStatus==='final' ? 'invalid_finalization' : e.reportStatus==='draft' ? 'draft' : 'missing'
    const basis={ eventId:e.id,programId:e.program,lpj,reportVersion:lpj==='final'?e.reportVersion:null } as const
    if (row.role!=='owner') return { ...basis,finance:null }
    if (lpj!=='final' || !e.snapshot) return { ...basis,finance:{ state:'missing_eligible_snapshot' } as const }
    const { version,capturedAtSeconds,...frozen }=e.snapshot
    if (version!==e.reportVersion || capturedAtSeconds!==e.reportAtSeconds || !e.observedBook)
      return { ...basis,finance:{ state:'snapshot_provenance_mismatch' } as const }
    const observed=e.observedBook
    const deltas=Object.keys(frozen).filter(k=>frozen[k as keyof Money]!==observed[k as keyof Money])
    return { ...basis,finance:{
      state:deltas.length ? 'differs_from_current_book' : 'matches_current_book',
      frozen,observed,deltas,capturedAt:new Date(capturedAtSeconds*1000).toISOString(),
    } as const }
  })
  const final=events.filter(e=>e.lpj==='final').length
  return {
    synthetic:true,year,timezone:'Asia/Jakarta',from,toExclusive,census:'current_completed_event_start_wib',
    coverage:checkedAtMs<dateWib(toExclusive)?'period_open'
      :!events.length?'no_eligible_events':final===events.length?'all_lpj_final':'lpj_incomplete',
    counts:{ completedEvents:events.length, finalLpj:final, unverifiedLpj:events.length-final },
    events,
    annualCash: row.role==='owner' ? { state:'withheld',reason:'event_snapshots_not_annual_books_and_transfer_provenance_missing' } : null,
  } as const
}
