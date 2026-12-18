ALTER TABLE finance_entries
ADD COLUMN kind TEXT NOT NULL DEFAULT 'general' CHECK (kind IN ('general','reimbursement') AND (kind='general' OR direction='expense'));

ALTER TABLE finance_entries
ADD COLUMN paid_on TEXT CHECK (paid_on IS NULL OR (kind='reimbursement' AND status='reconciled'));

CREATE INDEX finance_reimbursements_by_submitter ON finance_entries(workspace_id,submitted_by,id)
WHERE kind='reimbursement';

CREATE VIEW finance_posted_entries AS
SELECT *, CASE WHEN kind='reimbursement' THEN paid_on ELSE occurred_on END AS posting_date
FROM finance_entries
WHERE status IN ('approved','reconciled')
  AND (kind='general' OR (status='reconciled' AND paid_on IS NOT NULL));

DROP TRIGGER pora_report_capture_event_finance;

CREATE TRIGGER pora_report_capture_event_finance
AFTER UPDATE OF status ON pora_event_reports
WHEN OLD.status='draft' AND NEW.status='final'
BEGIN
  INSERT INTO pora_report_finance_snapshots(workspace_id,event_id,report_version,
    approved_budget,accepted_income,accepted_expense,reconciled_expense,captured_at)
  SELECT NEW.workspace_id,NEW.event_id,NEW.version,
    (SELECT COALESCE(SUM(b.quantity*b.unit_price_idr),0) FROM finance_budget_lines b
      WHERE b.workspace_id=NEW.workspace_id AND b.event_id=NEW.event_id AND b.status='approved'),
    COALESCE(SUM(CASE WHEN f.direction='income' THEN f.amount_idr END),0),
    COALESCE(SUM(CASE WHEN f.direction='expense' THEN f.amount_idr END),0),
    COALESCE(SUM(CASE WHEN f.direction='expense' AND f.status='reconciled' THEN f.amount_idr END),0),
    NEW.updated_at
  FROM finance_posted_entries f
  WHERE f.workspace_id=NEW.workspace_id AND f.event_id=NEW.event_id;
END;
