CREATE TABLE pora_report_finance_snapshots (
  workspace_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  report_version INTEGER NOT NULL,
  approved_budget INTEGER NOT NULL CHECK (approved_budget >= 0),
  accepted_income INTEGER NOT NULL CHECK (accepted_income >= 0),
  accepted_expense INTEGER NOT NULL CHECK (accepted_expense >= 0),
  reconciled_expense INTEGER NOT NULL CHECK (reconciled_expense BETWEEN 0 AND accepted_expense),
  captured_at INTEGER NOT NULL,
  PRIMARY KEY(workspace_id,event_id),
  FOREIGN KEY(workspace_id,event_id) REFERENCES pora_event_reports(workspace_id,event_id)
) STRICT;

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
  FROM finance_entries f
  WHERE f.workspace_id=NEW.workspace_id AND f.event_id=NEW.event_id AND f.status IN ('approved','reconciled');
END;
