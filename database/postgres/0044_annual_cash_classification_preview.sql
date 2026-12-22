BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

-- Review-only preview; never assign classes or pair legs automatically.
-- A proof digest here confirms only an existing expense attachment matching the
-- selected bytes' digest. It cannot substantiate the income leg or verify a bank
-- source. Retain owner approval of an evidence/provenance policy as a release gate.
CREATE FUNCTION staging_cash_pair_preview(
  requested_workspace text, expense_id text, expense_version integer,
  income_id text, income_version integer, expected_expense_digest text
) RETURNS text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,ayn_office AS $$
 WITH actor AS MATERIALIZED (
   SELECT id FROM staging_finance_actor() a WHERE a.workspace_id=requested_workspace
     AND requested_workspace ~ '^[A-Za-z0-9_-]{1,100}$'
     AND expense_id ~ '^[A-Za-z0-9_-]{1,100}$' AND income_id ~ '^[A-Za-z0-9_-]{1,100}$'
     AND expense_id<>income_id AND expense_version>0 AND income_version>0
     AND length(expected_expense_digest)=64 AND expected_expense_digest !~ '[^0-9a-f]'
 ), legs AS MATERIALIZED (
   SELECT e.version AS expense_current, i.version AS income_current,
     e.direction='expense' AND i.direction='income'
       AND e.kind='general' AND i.kind='general'
       AND e.book_kind='organization' AND i.book_kind='organization'
       AND e.status='reconciled' AND i.status='reconciled'
       AND e.division_id IS NULL AND i.division_id IS NULL
       AND e.amount_idr=i.amount_idr AND e.occurred_on=i.occurred_on
       AND e.event_id IS DISTINCT FROM i.event_id AS structural_match
   FROM actor
   JOIN finance_entries e ON e.workspace_id=requested_workspace AND e.id=expense_id AND e.book_kind<>'personal'
   JOIN finance_entries i ON i.workspace_id=requested_workspace AND i.id=income_id AND i.book_kind<>'personal'
 )
 SELECT CASE
   WHEN expense_current<>expense_version OR income_current<>income_version THEN 'stale_entry_version'
   WHEN NOT structural_match THEN 'unsupported_pair_shape'
   WHEN EXISTS(SELECT 1 FROM finance_annual_cash_classifications c
       WHERE c.workspace_id=requested_workspace AND c.entry_id IN (expense_id,income_id))
     THEN 'classification_already_exists'
   WHEN NOT EXISTS(SELECT 1 FROM finance_proofs p
       WHERE p.workspace_id=requested_workspace AND p.entry_id=expense_id AND p.digest=expected_expense_digest)
     THEN 'expense_evidence_missing_or_distinct'
   ELSE 'review_only_source_not_verified'
 END FROM legs
$$;

REVOKE ALL ON FUNCTION staging_cash_pair_preview(text,text,integer,text,integer,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staging_cash_pair_preview(text,text,integer,text,integer,text) TO ayn_staging_iam_agenda;
COMMIT;
