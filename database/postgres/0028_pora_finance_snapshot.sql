BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE TABLE pora_report_finance_snapshots (
  workspace_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  report_version INTEGER NOT NULL,
  approved_budget NUMERIC(38,0) NOT NULL CHECK (approved_budget>=0),
  accepted_income NUMERIC(38,0) NOT NULL CHECK (accepted_income>=0),
  accepted_expense NUMERIC(38,0) NOT NULL CHECK (accepted_expense>=0),
  reconciled_expense NUMERIC(38,0) NOT NULL CHECK (reconciled_expense BETWEEN 0 AND accepted_expense),
  captured_at BIGINT NOT NULL,
  PRIMARY KEY(workspace_id,event_id),
  FOREIGN KEY(workspace_id,event_id) REFERENCES pora_event_reports(workspace_id,event_id)
);
CREATE TABLE pora_report_exports (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  report_version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  includes_finance BOOLEAN NOT NULL,
  created_at BIGINT NOT NULL,
  FOREIGN KEY(workspace_id,event_id) REFERENCES pora_event_reports(workspace_id,event_id)
);

CREATE FUNCTION check_pora_report_edit() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,ayn_office AS $$
BEGIN
  IF OLD.status<>'draft' OR NEW.version<>OLD.version+1 OR
    (NEW.status='final' AND (NEW.results,NEW.evaluation,NEW.follow_up,NEW.author_mandate_id)
      IS DISTINCT FROM (OLD.results,OLD.evaluation,OLD.follow_up,OLD.author_mandate_id)) THEN
    RAISE EXCEPTION 'Invalid report edit' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER check_pora_report_edit BEFORE UPDATE ON pora_event_reports
  FOR EACH ROW EXECUTE FUNCTION check_pora_report_edit();

CREATE FUNCTION capture_pora_finance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ayn_office AS $$
BEGIN
  -- Ledger and budget writers take the same workspace lock before commit.
  PERFORM 1 FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  INSERT INTO pora_report_finance_snapshots
  SELECT NEW.workspace_id,NEW.event_id,NEW.version,
    (SELECT COALESCE(sum(b.quantity*b.unit_price_idr),0) FROM finance_budget_lines b
      WHERE b.workspace_id=NEW.workspace_id AND b.event_id=NEW.event_id AND b.status='approved'),
    COALESCE(sum(f.amount_idr) FILTER(WHERE f.direction='income'),0),
    COALESCE(sum(f.amount_idr) FILTER(WHERE f.direction='expense'),0),
    COALESCE(sum(f.amount_idr) FILTER(WHERE f.direction='expense' AND f.status='reconciled'),0),
    NEW.updated_at
  FROM finance_posted_entries f WHERE f.workspace_id=NEW.workspace_id AND f.event_id=NEW.event_id
    AND f.book_kind='organization';
  RETURN NULL;
END;
$$;
CREATE TRIGGER capture_pora_finance AFTER UPDATE OF status ON pora_event_reports
  FOR EACH ROW WHEN (OLD.status='draft' AND NEW.status='final') EXECUTE FUNCTION capture_pora_finance();

ALTER FUNCTION record_pora_event_report() SECURITY DEFINER;
ALTER TABLE pora_report_finance_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE pora_report_exports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pora_report_finance_snapshots,pora_report_exports FROM PUBLIC;
REVOKE ALL ON FUNCTION capture_pora_finance(),check_pora_report_edit() FROM PUBLIC;
GRANT SELECT,INSERT ON pora_event_reports TO ayn_staging_iam_agenda;
GRANT UPDATE (results,evaluation,follow_up,author_mandate_id,updated_by,updated_at,status,version)
  ON pora_event_reports TO ayn_staging_iam_agenda;
GRANT SELECT ON pora_report_finance_snapshots TO ayn_staging_iam_agenda;
GRANT INSERT ON pora_report_exports TO ayn_staging_iam_agenda;
ALTER POLICY staging_pora_report_count ON pora_event_reports USING (staging_pora_manager(workspace_id)
  AND EXISTS(SELECT 1 FROM pora_events e WHERE e.workspace_id=pora_event_reports.workspace_id
    AND e.id=pora_event_reports.event_id AND e.status='completed'));
CREATE POLICY staging_pora_report_insert ON pora_event_reports FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (staging_pora_manager(workspace_id) AND status='draft' AND version=1
    AND EXISTS(SELECT 1 FROM staging_actor() a WHERE a.role='assistant' AND a.id=author_mandate_id AND a.id=updated_by)
    AND EXISTS(SELECT 1 FROM pora_events e WHERE e.workspace_id=pora_event_reports.workspace_id
      AND e.id=pora_event_reports.event_id AND e.status='completed'));
CREATE POLICY staging_pora_report_update ON pora_event_reports FOR UPDATE TO ayn_staging_iam_agenda
  USING (status='draft' AND staging_pora_manager(workspace_id) AND EXISTS(
    SELECT 1 FROM staging_actor() a JOIN mandates author ON author.id=author_mandate_id
    WHERE (a.role='owner' AND a.subject<>author.subject)
      OR (a.role='assistant' AND (a.subject=author.subject OR NOT EXISTS(
        SELECT 1 FROM active_mandates m WHERE m.id=author_mandate_id)))))
  WITH CHECK (staging_pora_manager(workspace_id) AND EXISTS(
    SELECT 1 FROM staging_actor() a JOIN mandates author ON author.id=author_mandate_id
    WHERE a.id=updated_by AND ((a.role='assistant' AND a.id=author_mandate_id AND status='draft') OR
      (a.role='owner' AND a.subject<>author.subject AND status='final'))));
CREATE POLICY staging_pora_snapshot_owner ON pora_report_finance_snapshots FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM staging_actor() a WHERE a.role='owner' AND a.event_id IS NULL
    AND a.division_id IS NULL AND a.workspace_id=pora_report_finance_snapshots.workspace_id));
CREATE POLICY staging_pora_audit_export ON pora_report_exports FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (staging_pora_manager(workspace_id) AND EXISTS(SELECT 1 FROM staging_actor() a
    WHERE a.id=actor_mandate_id AND (NOT includes_finance OR a.role='owner')) AND EXISTS(
      SELECT 1 FROM pora_event_reports r WHERE r.workspace_id=pora_report_exports.workspace_id
        AND r.event_id=pora_report_exports.event_id AND r.version=report_version AND r.status='final'));
COMMIT;
