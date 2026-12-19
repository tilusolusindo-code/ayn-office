BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE TABLE finance_entries (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  event_id TEXT,
  division_id TEXT,
  direction TEXT NOT NULL CHECK (direction IN ('income','expense')),
  amount_idr BIGINT NOT NULL CHECK (amount_idr BETWEEN 1 AND 1000000000000),
  occurred_on DATE NOT NULL,
  memo TEXT NOT NULL CHECK (length(btrim(memo)) BETWEEN 1 AND 200),
  submitted_by TEXT NOT NULL REFERENCES mandates(id),
  updated_by TEXT NOT NULL REFERENCES mandates(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','reconciled')),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note)<=1000),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version>=1),
  updated_at BIGINT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'general' CHECK (kind IN ('general','reimbursement') AND (kind='general' OR direction='expense')),
  paid_on DATE CHECK (paid_on IS NULL OR (kind='reimbursement' AND status='reconciled' AND paid_on>=occurred_on)),
  book_kind TEXT NOT NULL DEFAULT 'organization' CHECK (book_kind IN ('organization','personal','merchandise','aid')),
  personal_subject TEXT REFERENCES identities(subject),
  PRIMARY KEY(workspace_id,id),
  FOREIGN KEY(workspace_id,event_id) REFERENCES pora_events(workspace_id,id),
  FOREIGN KEY(workspace_id,event_id,division_id) REFERENCES access_divisions(workspace_id,event_id,id),
  CHECK (division_id IS NULL OR (event_id IS NOT NULL AND direction='expense')),
  CHECK (book_kind='organization' OR (event_id IS NULL AND division_id IS NULL AND kind='general')),
  CHECK (book_kind='personal' OR status NOT IN ('rejected','reconciled') OR length(btrim(note))>0),
  CHECK (kind<>'reimbursement' OR status<>'reconciled' OR paid_on IS NOT NULL),
  CHECK ((book_kind='personal' AND personal_subject IS NOT NULL AND status='reconciled') OR
    (book_kind<>'personal' AND personal_subject IS NULL))
);
CREATE INDEX finance_book_scope ON finance_entries(workspace_id,book_kind,event_id,id COLLATE "C");
CREATE INDEX finance_cash_export ON finance_entries(workspace_id,book_kind,event_id,
  (CASE WHEN kind='reimbursement' THEN paid_on ELSE occurred_on END),id COLLATE "C")
  WHERE status IN ('approved','reconciled');
CREATE INDEX finance_personal_scope ON finance_entries(workspace_id,personal_subject,id COLLATE "C") WHERE book_kind='personal';

CREATE VIEW finance_posted_entries WITH (security_invoker=true) AS
SELECT *, CASE WHEN kind='reimbursement' THEN paid_on ELSE occurred_on END AS posting_date
FROM finance_entries WHERE status IN ('approved','reconciled')
  AND (kind='general' OR (status='reconciled' AND paid_on IS NOT NULL));

CREATE TABLE finance_entry_audit (
  workspace_id TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  status TEXT NOT NULL,
  note TEXT NOT NULL,
  occurred_at BIGINT NOT NULL,
  PRIMARY KEY(workspace_id,entry_id,version),
  FOREIGN KEY(workspace_id,entry_id) REFERENCES finance_entries(workspace_id,id)
);
CREATE TABLE finance_export_audit (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  event_id TEXT,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL CHECK(end_date>=start_date),
  row_count INTEGER NOT NULL CHECK(row_count BETWEEN 0 AND 1000),
  occurred_at BIGINT NOT NULL,
  book_kind TEXT NOT NULL CHECK(book_kind IN ('organization','personal','merchandise','aid')),
  FOREIGN KEY(workspace_id,event_id) REFERENCES pora_events(workspace_id,id)
);
CREATE INDEX finance_export_history ON finance_export_audit(workspace_id,occurred_at,id);

CREATE FUNCTION record_cash_entry() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ayn_office AS $$
BEGIN
  PERFORM 1 FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF TG_OP='UPDATE' THEN
    IF NEW.version<>OLD.version+1 OR NOT (
      (OLD.status='pending' AND NEW.status IN ('approved','rejected')) OR
      (OLD.status='approved' AND NEW.status='reconciled')
    ) THEN RAISE EXCEPTION 'Invalid cash transition' USING ERRCODE='23514'; END IF;
  END IF;
  INSERT INTO finance_entry_audit VALUES(NEW.workspace_id,NEW.id,NEW.version,NEW.updated_by,NEW.status,NEW.note,NEW.updated_at);
  RETURN NULL;
END;
$$;
CREATE TRIGGER record_cash_entry AFTER INSERT OR UPDATE ON finance_entries FOR EACH ROW EXECUTE FUNCTION record_cash_entry();

CREATE FUNCTION staging_finance_actor()
RETURNS TABLE(id text,subject text,workspace_id text,role text)
LANGUAGE sql STABLE SET search_path=pg_catalog,ayn_office AS $$
  SELECT a.id,a.subject,a.workspace_id,a.role FROM staging_actor() a
  WHERE a.role IN ('owner','treasurer') AND a.event_id IS NULL AND a.division_id IS NULL
$$;

-- Only identifiers and labels needed for a scope picker are exposed across these module boundaries.
CREATE VIEW finance_event_options WITH (security_barrier=true) AS
SELECT e.workspace_id,e.id,e.name,e.program_id FROM pora_events e
JOIN staging_finance_actor() a ON a.workspace_id=e.workspace_id;
CREATE VIEW finance_program_options WITH (security_barrier=true) AS
SELECT p.workspace_id,p.id,p.name FROM pora_programs p JOIN staging_finance_actor() a ON a.workspace_id=p.workspace_id;
CREATE VIEW finance_division_options WITH (security_barrier=true) AS
SELECT d.workspace_id,d.event_id,d.id,d.name FROM access_divisions d JOIN staging_finance_actor() a ON a.workspace_id=d.workspace_id;

ALTER TABLE finance_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_entry_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_export_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON finance_entries,finance_entry_audit,finance_export_audit,finance_posted_entries,
  finance_event_options,finance_program_options,finance_division_options FROM PUBLIC;
REVOKE ALL ON FUNCTION record_cash_entry(),staging_finance_actor() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staging_finance_actor() TO ayn_staging_iam_agenda;
GRANT SELECT ON finance_entries,finance_posted_entries,finance_event_options,finance_program_options,
  finance_division_options TO ayn_staging_iam_agenda;
GRANT INSERT ON finance_entries,finance_export_audit TO ayn_staging_iam_agenda;
GRANT UPDATE (status,note,paid_on,version,updated_by,updated_at) ON finance_entries TO ayn_staging_iam_agenda;

CREATE POLICY staging_finance_entry_read ON finance_entries FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM staging_finance_actor() a WHERE a.workspace_id=finance_entries.workspace_id
    AND (book_kind<>'personal' OR (a.role='owner' AND a.subject=personal_subject))));
CREATE POLICY staging_finance_entry_insert ON finance_entries FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (version=1 AND kind='general' AND EXISTS(SELECT 1 FROM staging_finance_actor() a
    WHERE a.workspace_id=finance_entries.workspace_id AND a.id=submitted_by AND a.id=updated_by
      AND ((book_kind<>'personal' AND status='pending') OR
        (book_kind='personal' AND a.role='owner' AND status='reconciled' AND a.subject=personal_subject))));
CREATE POLICY staging_finance_entry_decide ON finance_entries FOR UPDATE TO ayn_staging_iam_agenda
  USING (book_kind<>'personal' AND status IN ('pending','approved') AND EXISTS(
    SELECT 1 FROM staging_finance_actor() a JOIN mandates m ON m.id=submitted_by
    WHERE a.workspace_id=finance_entries.workspace_id AND a.subject<>m.subject))
  WITH CHECK (book_kind<>'personal' AND status IN ('approved','rejected','reconciled') AND EXISTS(
    SELECT 1 FROM staging_finance_actor() a JOIN mandates m ON m.id=submitted_by
    WHERE a.workspace_id=finance_entries.workspace_id AND a.subject<>m.subject AND a.id=updated_by));
CREATE POLICY staging_finance_export_audit ON finance_export_audit FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (EXISTS(SELECT 1 FROM staging_finance_actor() a WHERE a.workspace_id=finance_export_audit.workspace_id
    AND a.id=actor_mandate_id AND (book_kind<>'personal' OR a.role='owner')));
COMMIT;
