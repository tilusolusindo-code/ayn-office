import type {AnnualOfficeObservedCount,AnnualPoraActivityCount,AnnualPoraCoverageCursor} from '../../../../packages/contracts/src/annual-pora-coverage'
import type { QueryClient } from '../access/postgres-delegation'

type Money = { approvedBudget: string; acceptedIncome: string; acceptedExpense: string; reconciledExpense: string }
type Snapshot = Money & { version: number; capturedAtSeconds: number }
type Row = {
  role: 'owner' | 'assistant'
  completed:number;final:number;has_more:boolean
  month_activity:{month:number;completed:number;final:number;late:number}[]|null
  agenda_activity:{month:number;total:number;added:number;edited:number;unknown:number}[]|null
  book_comparison:{basis:'current_book_against_exact_frozen_lpj';compared:number;matching:number;differing:number;
    withoutExactSnapshot:number;changes:{approvedBudget:number;acceptedIncome:number;acceptedExpense:number;reconciledExpense:number}}|null
  finance_evidence:{exactSnapshots:number;missingSnapshots:number;mismatchedSnapshots:number;frozenApprovedBudgetIdr:string|null}|null
  events: {
    id: string
    name: string
    program: string
    startMs: number
    endMs: number
    reportStatus: 'draft' | 'final' | null
    reportVersion: number | null
    reportAtSeconds: number | null
    reportAtMs: number | null
    verifiedFinal: boolean | null
    snapshot: Snapshot | null
    observedBook: Money | null
  }[]
}

// Keep page detail and whole-cohort reconciliation on exactly the same current-book basis.
const budgetFor=(event:'c'|'e')=>`COALESCE((
  SELECT sum(b.quantity::numeric*b.unit_price_idr) FROM ayn_office.finance_budget_lines b
  WHERE b.workspace_id=${event}.workspace_id AND b.event_id=${event}.id AND b.status='approved'
),0)::text`
const bookFor=(event:'c'|'e')=>`
  SELECT COALESCE(sum(x.amount_idr) FILTER(WHERE x.direction='income'),0)::text AS income,
    COALESCE(sum(x.amount_idr) FILTER(WHERE x.direction='expense'),0)::text AS expense,
    COALESCE(sum(x.amount_idr) FILTER(WHERE x.direction='expense' AND x.status='reconciled'),0)::text AS reconciled
  FROM ayn_office.finance_posted_entries x
  WHERE a.role='owner' AND f.event_id IS NOT NULL AND x.workspace_id=${event}.workspace_id
    AND x.event_id=${event}.id AND x.book_kind='organization'`

const sql = `WITH reader AS (
  SELECT a.workspace_id,a.role FROM ayn_office.staging_actor() a
  JOIN ayn_office.identities i ON i.subject=a.subject
  WHERE a.workspace_id=$1 AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
    AND ($5::text IS NULL OR i.email=$5)
), cohort AS MATERIALIZED (
  SELECT e.workspace_id,e.id,e.starts_at_ms,e.ends_at_ms,r.status AS report_status,r.version AS report_version,
    r.updated_at AS report_at_seconds,
    COALESCE(r.finalized_at_ms,r.updated_at*1000) AS report_at_ms,
    r.status='final' AND r.updated_at<=$4
      AND COALESCE(r.finalized_at_ms,r.updated_at*1000) BETWEEN e.ends_at_ms AND $6 AS verified_final
  FROM reader a JOIN ayn_office.pora_events e ON e.workspace_id=a.workspace_id
  LEFT JOIN ayn_office.pora_event_reports r ON r.workspace_id=e.workspace_id AND r.event_id=e.id
  WHERE e.status='completed' AND e.starts_at_ms>=$2 AND e.starts_at_ms<$3
), eligible_final AS MATERIALIZED (
  SELECT c.* FROM cohort c WHERE c.verified_final
), valid_cursor AS (
  SELECT 1 FROM reader WHERE ($7::bigint IS NULL AND $8::text IS NULL)
    OR EXISTS (SELECT 1 FROM cohort c WHERE c.starts_at_ms=$7 AND c.id=$8)
), totals AS (
  SELECT count(*)::int AS completed,
    (SELECT count(*)::int FROM eligible_final) AS final
  FROM cohort c
), lookahead AS MATERIALIZED (
  SELECT c.* FROM cohort c CROSS JOIN valid_cursor
  WHERE $7::bigint IS NULL OR (c.starts_at_ms,c.id COLLATE "C")>($7,$8)
  ORDER BY c.starts_at_ms,c.id COLLATE "C" LIMIT 21
), page AS MATERIALIZED (
  SELECT * FROM lookahead ORDER BY starts_at_ms,id COLLATE "C" LIMIT 20
)
SELECT a.role,totals.completed,totals.final,
  CASE WHEN $10::boolean THEN (
    SELECT COALESCE(jsonb_agg(m ORDER BY m.month),'[]'::jsonb)
    FROM (
      SELECT extract(month from to_timestamp(c.starts_at_ms/1000.0) AT TIME ZONE 'Asia/Jakarta')::int AS month,
        count(*)::int AS completed,count(*) FILTER (WHERE c.verified_final)::int AS final,
        count(*) FILTER (WHERE c.verified_final AND c.report_at_ms>=$3)::int AS late
      FROM cohort c GROUP BY 1
    ) m
  ) END AS month_activity,
  CASE WHEN $11::boolean THEN (
    SELECT COALESCE(jsonb_agg(m ORDER BY m.month),'[]'::jsonb) FROM (
      SELECT extract(month from to_timestamp(e.starts_at/1000.0) AT TIME ZONE 'Asia/Jakarta')::int AS month,
        count(*)::int AS total,
        count(*) FILTER (WHERE known.ok AND e.created_at>=($3::bigint/1000))::int AS added,
        count(*) FILTER (WHERE known.ok AND e.created_at<($3::bigint/1000)
          AND e.updated_at>=($3::bigint/1000) AND e.version>1)::int AS edited,
        count(*) FILTER (WHERE NOT known.ok)::int AS unknown
      FROM ayn_office.agenda_entries e
      CROSS JOIN LATERAL (SELECT e.created_at<=e.updated_at AND e.updated_at<=$4 AS ok) known
      WHERE e.workspace_id=a.workspace_id AND e.visibility='office' AND e.status='scheduled'
        AND e.starts_at>=$2 AND e.starts_at<$3 GROUP BY 1
    ) m
  ) END AS agenda_activity,
  CASE WHEN $9::boolean AND a.role='owner' THEN (
    SELECT jsonb_build_object('exactSnapshots',s.exact,'missingSnapshots',s.missing,
      'mismatchedSnapshots',totals.final-s.exact-s.missing,
      'frozenApprovedBudgetIdr',CASE WHEN $6>=$3 AND totals.completed>0 AND s.exact=totals.completed
        THEN s.frozen_approved_budget::text END)
    FROM (
      SELECT count(*) FILTER (WHERE f.report_version=c.report_version AND f.captured_at=c.report_at_seconds)::int AS exact,
        count(*) FILTER (WHERE f.event_id IS NULL)::int AS missing,
        sum(f.approved_budget) FILTER (WHERE f.report_version=c.report_version AND f.captured_at=c.report_at_seconds) AS frozen_approved_budget
      FROM eligible_final c LEFT JOIN ayn_office.pora_report_finance_snapshots f
        ON f.workspace_id=c.workspace_id AND f.event_id=c.id
    ) s
  ) END AS finance_evidence,
  CASE WHEN $12::boolean AND a.role='owner' THEN (
    SELECT jsonb_build_object('basis','current_book_against_exact_frozen_lpj',
      'compared',count(*)::int,'matching',count(*) FILTER(WHERE NOT changed.differs)::int,
      'differing',count(*) FILTER(WHERE changed.differs)::int,
      'withoutExactSnapshot',totals.completed-count(*)::int,
      'changes',jsonb_build_object('approvedBudget',count(*) FILTER(WHERE delta.budget)::int,
        'acceptedIncome',count(*) FILTER(WHERE delta.income)::int,'acceptedExpense',count(*) FILTER(WHERE delta.expense)::int,
        'reconciledExpense',count(*) FILTER(WHERE delta.reconciled)::int))
    FROM eligible_final c JOIN ayn_office.pora_report_finance_snapshots f
      ON f.workspace_id=c.workspace_id AND f.event_id=c.id
      AND f.report_version=c.report_version AND f.captured_at=c.report_at_seconds
    CROSS JOIN LATERAL (${bookFor('c')}) book
    CROSS JOIN LATERAL (SELECT f.approved_budget::text IS DISTINCT FROM ${budgetFor('c')} AS budget,
      f.accepted_income::text IS DISTINCT FROM book.income AS income,
      f.accepted_expense::text IS DISTINCT FROM book.expense AS expense,
      f.reconciled_expense::text IS DISTINCT FROM book.reconciled AS reconciled) delta
    CROSS JOIN LATERAL (SELECT delta.budget OR delta.income OR delta.expense OR delta.reconciled AS differs) changed
  ) END AS book_comparison,
  (SELECT count(*)>20 FROM lookahead) AS has_more,COALESCE((
  SELECT jsonb_agg(jsonb_build_object(
    'id',e.id,'name',details.name,'program',details.program_id,'startMs',e.starts_at_ms,'endMs',e.ends_at_ms,
    'reportStatus',e.report_status,'reportVersion',e.report_version,'reportAtSeconds',e.report_at_seconds,
    'reportAtMs',e.report_at_ms,'verifiedFinal',e.verified_final,
    'snapshot',CASE WHEN f.event_id IS NOT NULL THEN jsonb_build_object(
      'version',f.report_version,'capturedAtSeconds',f.captured_at,
      'approvedBudget',f.approved_budget::text,'acceptedIncome',f.accepted_income::text,
      'acceptedExpense',f.accepted_expense::text,'reconciledExpense',f.reconciled_expense::text
    ) END,
    'observedBook',CASE WHEN f.event_id IS NOT NULL AND e.verified_final
      AND f.report_version=e.report_version AND f.captured_at=e.report_at_seconds
    THEN jsonb_build_object(
      'approvedBudget',${budgetFor('e')},
      'acceptedIncome',book.income,'acceptedExpense',book.expense,'reconciledExpense',book.reconciled
    ) END
  ) ORDER BY e.starts_at_ms,e.id COLLATE "C")
  FROM page e JOIN ayn_office.pora_events details ON details.workspace_id=e.workspace_id AND details.id=e.id
  LEFT JOIN ayn_office.pora_report_finance_snapshots f
    ON a.role='owner' AND f.workspace_id=e.workspace_id AND f.event_id=e.id
  LEFT JOIN LATERAL (${bookFor('e')}) book ON true
),'[]'::jsonb) AS events FROM reader a CROSS JOIN totals CROSS JOIN valid_cursor`

const dateWib=(date:string)=>Date.parse(date+'T00:00:00+07:00')
/** Native PORA/RAB/book/LPJ reader with existing selected-mandate RLS. The
 * trusted cutoff gates frozen LPJ evidence, not current event eligibility
 * or the current observed book. This is never an as-of reconstruction. */
export async function postgresAnnualPoraCoverage(
  db: QueryClient, workspace: string, year: number, checkedAtMs: number, identityEmail?:string,cursor?:AnnualPoraCoverageCursor,includeFinanceEvidence=false,includeActivityPeriods=false,includeObservation=false,compareBook=false,
) {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(workspace) || !Number.isInteger(year) || year<2000 || year>2098
    || !Number.isSafeInteger(checkedAtMs) || checkedAtMs<0 || checkedAtMs>8_640_000_000_000_000) return null
  const from=year+'-01-01', toExclusive=(year+1)+'-01-01'
  const { rows }=await db.query<Row>(sql,[workspace,dateWib(from),dateWib(toExclusive),Math.floor(checkedAtMs/1000),identityEmail??null,checkedAtMs,cursor?.afterStartMs??null,cursor?.afterId??null,includeFinanceEvidence?'true':'false',includeActivityPeriods||includeObservation?'true':'false',includeObservation?'true':'false',compareBook?'true':'false'])
  const row=rows[0]
  if (!row) return null
  const events=row.events.map(e=>{
    const lpj=e.endMs>checkedAtMs ? 'event_not_ended_at_cutoff' : e.verifiedFinal
      ? 'final' : e.reportStatus==='final' && (e.reportAtMs??0)>checkedAtMs ? 'not_final_at_cutoff'
      : e.reportStatus==='final' ? 'invalid_finalization' : e.reportStatus==='draft' ? 'draft' : 'missing'
    const basis={ eventId:e.id,eventName:e.name,programId:e.program,lpj,reportVersion:lpj==='final'?e.reportVersion:null } as const
    if (row.role!=='owner') return { ...basis,finance:null }
    if (lpj!=='final' || !e.snapshot) return { ...basis,finance:{ state:'missing_eligible_snapshot' } as const }
    const { version,capturedAtSeconds,...frozen }=e.snapshot
    if (version!==e.reportVersion || capturedAtSeconds!==e.reportAtSeconds || !e.observedBook)
      return { ...basis,finance:{ state:'snapshot_provenance_mismatch' } as const }
    const observed=e.observedBook
    const deltas=Object.keys(frozen).filter(k=>frozen[k as keyof Money]!==observed[k as keyof Money])
    return { ...basis,finance:{
      state:deltas.length ? 'differs_from_current_book' : 'matches_current_book',
      frozen,observed,deltas,capturedAt:new Date(e.reportAtMs??capturedAtSeconds*1000).toISOString(),
    } as const }
  })
  const {completed,final}=row
  const monthly=row.month_activity===null?undefined:Array.from({length:12},(_,i):AnnualPoraActivityCount=>{
    const activity=row.month_activity?.find(m=>m.month===i+1)
    return {completedEvents:activity?.completed??0,finalLpj:activity?.final??0,
      unverifiedLpj:activity?activity.completed-activity.final:0}
  })
  const quarterly=monthly&&Array.from({length:4},(_,i)=>monthly.slice(i*3,i*3+3).reduce((a,v)=>({
    completedEvents:a.completedEvents+v.completedEvents,finalLpj:a.finalLpj+v.finalLpj,unverifiedLpj:a.unverifiedLpj+v.unverifiedLpj,
  }),{completedEvents:0,finalLpj:0,unverifiedLpj:0}))
  const observed=row.agenda_activity===null?undefined:Array.from({length:12},(_,i):AnnualOfficeObservedCount=>{
    const a=row.agenda_activity?.find(m=>m.month===i+1)
    return {officeAgenda:a?.total??0,agendaAddedAfterYearClose:a?.added??0,agendaEditedAfterYearClose:a?.edited??0,
      agendaTimingUnknown:a?.unknown??0,lpjFinalizedAfterYearClose:row.month_activity?.find(m=>m.month===i+1)?.late??0}
  })
  const addObserved=(v:AnnualOfficeObservedCount,b:AnnualOfficeObservedCount):AnnualOfficeObservedCount=>({
    officeAgenda:v.officeAgenda+b.officeAgenda,
    agendaAddedAfterYearClose:v.agendaAddedAfterYearClose+b.agendaAddedAfterYearClose,
    agendaEditedAfterYearClose:v.agendaEditedAfterYearClose+b.agendaEditedAfterYearClose,
    agendaTimingUnknown:v.agendaTimingUnknown+b.agendaTimingUnknown,
    lpjFinalizedAfterYearClose:v.lpjFinalizedAfterYearClose+b.lpjFinalizedAfterYearClose,
  })
  const observation=observed?{
    kind:'current_rows_not_historical_snapshot',checkedAt:new Date(checkedAtMs).toISOString(),
    yearClosesAt:new Date(dateWib(toExclusive)).toISOString(),
    period:checkedAtMs<dateWib(toExclusive)?'open':'closed',agendaBasis:'scheduled_office_starts_wib',
    lpjBasis:'verified_lpj_at_observation_attributed_to_event_start_wib',
    corrections:'current_changes_may_refresh_this_view_never_rewrite_sealed_archives',
    monthly:observed,quarterly:Array.from({length:4},(_,i)=>observed.slice(3*i,3*i+3).reduce(addObserved)),
    annual:observed.reduce(addObserved),
  } as const:undefined
  const last=row.events.at(-1)
  const next=row.has_more&&last?{afterStartMs:last.startMs,afterId:last.id}:null
  return {
    year,timezone:'Asia/Jakarta',from,toExclusive,census:'current_completed_event_start_wib',
    coverage:checkedAtMs<dateWib(toExclusive)?'period_open'
      :!completed?'no_eligible_events':final===completed?'all_lpj_final':'lpj_incomplete',
    counts:{ completedEvents:completed, finalLpj:final, unverifiedLpj:completed-final },
    events,next,...(observation?{observation}:{}),...(monthly&&quarterly?{periodCounts:{monthly,quarterly}}:{}),...(includeFinanceEvidence?{financeEvidence:row.finance_evidence}:{}),
    ...(compareBook?{bookComparison:row.book_comparison}:{}),
    annualCash: row.role==='owner' ? { state:'withheld',reason:'event_snapshots_not_annual_books_and_transfer_provenance_missing' } : null,
  } as const
}
