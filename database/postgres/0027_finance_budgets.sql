BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE TABLE finance_budget_lines (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  event_id TEXT,
  program_id TEXT,
  division_id TEXT,
  label TEXT NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 160),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 100000),
  unit_price_idr BIGINT NOT NULL CHECK (unit_price_idr BETWEEN 1 AND 1000000000000),
  submitted_by TEXT NOT NULL REFERENCES mandates(id),
  updated_by TEXT NOT NULL REFERENCES mandates(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note)<=1000),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version>=1),
  updated_at BIGINT NOT NULL,
  PRIMARY KEY(workspace_id,id),
  FOREIGN KEY(workspace_id,event_id) REFERENCES pora_events(workspace_id,id),
  FOREIGN KEY(workspace_id,program_id) REFERENCES pora_programs(workspace_id,id),
  FOREIGN KEY(workspace_id,event_id,division_id) REFERENCES access_divisions(workspace_id,event_id,id),
  CHECK (program_id IS NULL OR event_id IS NULL),
  CHECK (division_id IS NULL OR (event_id IS NOT NULL AND program_id IS NULL)),
  CHECK (quantity*unit_price_idr<=1000000000000),
  CHECK (status<>'rejected' OR length(btrim(note))>0)
);
CREATE INDEX finance_budget_scope ON finance_budget_lines(workspace_id,event_id,program_id,division_id,id COLLATE "C");

CREATE TABLE finance_budget_audit (
  workspace_id TEXT NOT NULL,
  line_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  status TEXT NOT NULL,
  note TEXT NOT NULL,
  occurred_at BIGINT NOT NULL,
  PRIMARY KEY(workspace_id,line_id,version),
  FOREIGN KEY(workspace_id,line_id) REFERENCES finance_budget_lines(workspace_id,id)
);
CREATE TABLE finance_budget_exports (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  event_id TEXT,
  program_id TEXT,
  division_id TEXT,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  row_count INTEGER NOT NULL CHECK (row_count BETWEEN 0 AND 1000),
  occurred_at BIGINT NOT NULL,
  FOREIGN KEY(workspace_id,event_id) REFERENCES pora_events(workspace_id,id),
  FOREIGN KEY(workspace_id,program_id) REFERENCES pora_programs(workspace_id,id),
  FOREIGN KEY(workspace_id,event_id,division_id) REFERENCES access_divisions(workspace_id,event_id,id)
);

CREATE FUNCTION record_budget_line() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ayn_office AS $$
BEGIN
  PERFORM 1 FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF TG_OP='UPDATE' THEN
    IF OLD.status<>'pending' OR NEW.status NOT IN ('approved','rejected') OR NEW.version<>OLD.version+1 THEN
      RAISE EXCEPTION 'Invalid budget transition' USING ERRCODE='23514';
    END IF;
  END IF;
  INSERT INTO finance_budget_audit VALUES(NEW.workspace_id,NEW.id,NEW.version,NEW.updated_by,NEW.status,NEW.note,NEW.updated_at);
  RETURN NULL;
END;
$$;
CREATE TRIGGER record_budget_line AFTER INSERT OR UPDATE ON finance_budget_lines
  FOR EACH ROW EXECUTE FUNCTION record_budget_line();

ALTER TABLE finance_budget_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_budget_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_budget_exports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON finance_budget_lines,finance_budget_audit,finance_budget_exports FROM PUBLIC;
REVOKE ALL ON FUNCTION record_budget_line() FROM PUBLIC;
GRANT SELECT,INSERT ON finance_budget_lines TO ayn_staging_iam_agenda;
GRANT UPDATE (status,note,version,updated_by,updated_at) ON finance_budget_lines TO ayn_staging_iam_agenda;
GRANT INSERT ON finance_budget_exports TO ayn_staging_iam_agenda;

CREATE POLICY staging_budget_read ON finance_budget_lines FOR SELECT TO ayn_staging_iam_agenda
  USING (workspace_id IN (SELECT a.workspace_id FROM staging_finance_actor() a));
CREATE POLICY staging_budget_insert ON finance_budget_lines FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (status='pending' AND version=1 AND EXISTS(SELECT 1 FROM staging_finance_actor() a
    WHERE a.workspace_id=finance_budget_lines.workspace_id AND a.id=submitted_by AND a.id=updated_by));
CREATE POLICY staging_budget_decide ON finance_budget_lines FOR UPDATE TO ayn_staging_iam_agenda
  USING (status='pending' AND EXISTS(SELECT 1 FROM staging_finance_actor() a JOIN mandates m ON m.id=submitted_by
    WHERE a.workspace_id=finance_budget_lines.workspace_id AND a.subject<>m.subject))
  WITH CHECK (status IN ('approved','rejected') AND EXISTS(
    SELECT 1 FROM staging_finance_actor() a JOIN mandates m ON m.id=submitted_by
    WHERE a.workspace_id=finance_budget_lines.workspace_id AND a.subject<>m.subject AND a.id=updated_by));
CREATE POLICY staging_budget_export_audit ON finance_budget_exports FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (EXISTS(SELECT 1 FROM staging_finance_actor() a
    WHERE a.workspace_id=finance_budget_exports.workspace_id AND a.id=actor_mandate_id));
COMMIT;
