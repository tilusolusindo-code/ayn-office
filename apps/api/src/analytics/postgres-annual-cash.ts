import type {QueryClient} from '../access/postgres-delegation'

type Row={
  posted:string;external_count:string;transfer_legs:string;unclassified:string;invalid_pair:string;
  gross_income:string;gross_expense:string;external_income:string;external_expense:string;
  transfer_volume:string;counterpart_not_current:string;conflicting_evidence:string;unsupported_shape:string;
}

const query=`WITH reader AS (
  SELECT workspace_id FROM ayn_office.staging_finance_actor() WHERE workspace_id=$1
), cohort AS MATERIALIZED (
  SELECT f.workspace_id,f.id,f.event_id,f.division_id,f.version,f.direction,f.amount_idr,f.status,f.kind,f.posting_date
  FROM reader a JOIN ayn_office.finance_posted_entries f ON f.workspace_id=a.workspace_id
  WHERE f.book_kind='organization' AND f.posting_date>=$2::date AND f.posting_date<$3::date
), with_class AS MATERIALIZED (
  SELECT f.*,CASE WHEN v.id IS NOT NULL THEN c.classification END AS classification,
    c.paired_entry_id,c.paired_entry_version,c.evidence_ref
  FROM cohort f LEFT JOIN ayn_office.finance_annual_cash_classifications c
    ON c.workspace_id=f.workspace_id AND c.entry_id=f.id AND c.entry_version=f.version
  -- Do not mistake a valid looking proof reference for a finance-role attestation.
  LEFT JOIN ayn_office.mandates v ON v.id=c.verified_by AND v.workspace_id=f.workspace_id
    AND v.event_id IS NULL AND v.division_id IS NULL AND v.role IN ('owner','treasurer')
), transfers AS MATERIALIZED (
  SELECT * FROM with_class WHERE classification='internal_transfer'
), classified AS (
  SELECT f.*,
    CASE WHEN f.classification='external' THEN 'external'
      WHEN f.classification='internal_transfer' THEN CASE
        WHEN p.id IS NULL OR f.paired_entry_version IS DISTINCT FROM p.version
          OR p.paired_entry_version IS DISTINCT FROM f.version OR p.paired_entry_id IS DISTINCT FROM f.id
          THEN 'counterpart_not_current'
        WHEN p.evidence_ref IS DISTINCT FROM f.evidence_ref THEN 'conflicting_evidence'
        -- Match the supported structural scope of the review-only 0044 preview:
        -- no division legs and no pairing across distinct posting dates.
        WHEN p.amount_idr=f.amount_idr AND p.direction<>f.direction AND p.event_id IS DISTINCT FROM f.event_id
          AND p.division_id IS NULL AND f.division_id IS NULL AND p.posting_date=f.posting_date
          AND p.status='reconciled' AND f.status='reconciled' AND p.kind='general' AND f.kind='general'
          THEN 'internal_transfer'
        ELSE 'unsupported_shape' END
      ELSE 'unclassified' END AS classification_state
  FROM with_class f
  LEFT JOIN transfers p ON f.classification='internal_transfer' AND p.workspace_id=f.workspace_id AND p.id=f.paired_entry_id
), totals AS (
  SELECT count(*)::text AS posted,
    count(*) FILTER (WHERE classification_state='external')::text AS external_count,
    count(*) FILTER (WHERE classification_state='internal_transfer')::text AS transfer_legs,
    count(*) FILTER (WHERE classification_state='unclassified')::text AS unclassified,
    count(*) FILTER (WHERE classification_state IN ('counterpart_not_current','conflicting_evidence','unsupported_shape'))::text AS invalid_pair,
    count(*) FILTER (WHERE classification_state='counterpart_not_current')::text AS counterpart_not_current,
    count(*) FILTER (WHERE classification_state='conflicting_evidence')::text AS conflicting_evidence,
    count(*) FILTER (WHERE classification_state='unsupported_shape')::text AS unsupported_shape,
    COALESCE(sum(amount_idr) FILTER (WHERE direction='income'),0)::text AS gross_income,
    COALESCE(sum(amount_idr) FILTER (WHERE direction='expense'),0)::text AS gross_expense,
    COALESCE(sum(amount_idr) FILTER (WHERE classification_state='external' AND direction='income'),0)::text AS external_income,
    COALESCE(sum(amount_idr) FILTER (WHERE classification_state='external' AND direction='expense'),0)::text AS external_expense,
    COALESCE(sum(amount_idr) FILTER (WHERE classification_state='internal_transfer' AND direction='income'),0)::text AS transfer_volume
  FROM classified
)
SELECT totals.* FROM reader CROSS JOIN totals`

/** Runtime candidate, not an as-of snapshot or deployed endpoint. The caller
 * must already hold a scoped transaction; staging finance RLS authorizes the
 * live owner/treasurer's selected workspace mandate in the SQL statement. */
export async function postgresAnnualCash(db:QueryClient,workspace:string,year:number,includeReconciliation=false) {
  if(!/^[A-Za-z0-9_-]{1,100}$/.test(workspace)||!Number.isInteger(year)||year<2000||year>2098)return null
  const from=`${year}-01-01`,toExclusive=`${year+1}-01-01`
  const result=(await db.query<Row>(query,[workspace,from,toExclusive])).rows[0]
  if(!result)return null
  const classified=result.posted!=='0'&&result.unclassified==='0'&&result.invalid_pair==='0'
  const net=(income:string,expense:string)=>(BigInt(income)-BigInt(expense)).toString()
  return {
    year,timezone:'Asia/Jakarta',currency:'IDR',from,toExclusive,
    census:'current_approved_or_reconciled_organization_and_event_postings',
    basis:'posting_date_uses_paid_date_for_reconciled_reimbursements',
    gross:{
      label:'ledger_postings_including_possible_internal_transfers',
      income:result.gross_income,expense:result.gross_expense,netMovement:net(result.gross_income,result.gross_expense),
    },
    external:classified?{
      label:'cash_movement_excluding_verified_paired_internal_transfers',
      income:result.external_income,expense:result.external_expense,netMovement:net(result.external_income,result.external_expense),
      removedPairedTransferVolume:result.transfer_volume,
    }:null,
    coverage:{
      state:result.posted==='0'?'no_postings':classified?'classified_current_postings':'external_total_withheld',
      posted:result.posted,external:result.external_count,
      verifiedTransferPairs:(BigInt(result.transfer_legs)/2n).toString(),
      missingClassification:result.unclassified,invalidTransferLegs:result.invalid_pair,
      limitation:'does_not_attest_historical_snapshot_or_source_completeness',
    },
    ...(includeReconciliation?{reconciliation:{
      basis:'invalid_internal_transfer_legs_current_cohort',
      counterpartNotCurrent:result.counterpart_not_current,
      conflictingEvidence:result.conflicting_evidence,
      unsupportedShape:result.unsupported_shape,
    }}:{}),
  } as const
}
