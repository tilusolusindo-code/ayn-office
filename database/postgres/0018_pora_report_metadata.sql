BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE TABLE pora_event_reports (
  workspace_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  results TEXT NOT NULL,
  evaluation TEXT NOT NULL,
  follow_up TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','final')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version>=1),
  author_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  updated_by TEXT NOT NULL REFERENCES mandates(id),
  updated_at BIGINT NOT NULL,
  PRIMARY KEY(workspace_id,event_id),
  FOREIGN KEY(workspace_id,event_id) REFERENCES pora_events(workspace_id,id)
);
CREATE INDEX pora_event_reports_final ON pora_event_reports(workspace_id,event_id) WHERE status='final';
CREATE TABLE pora_event_report_audit (
  workspace_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  status TEXT NOT NULL CHECK (status IN ('draft','final')),
  results TEXT NOT NULL,
  evaluation TEXT NOT NULL,
  follow_up TEXT NOT NULL,
  occurred_at BIGINT NOT NULL,
  PRIMARY KEY(workspace_id,event_id,version),
  FOREIGN KEY(workspace_id,event_id) REFERENCES pora_event_reports(workspace_id,event_id)
);
CREATE FUNCTION record_pora_event_report() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,ayn_office AS $$
BEGIN
  INSERT INTO pora_event_report_audit
  VALUES (NEW.workspace_id,NEW.event_id,NEW.version,NEW.updated_by,NEW.status,NEW.results,NEW.evaluation,NEW.follow_up,NEW.updated_at);
  RETURN NULL;
END;
$$;
CREATE TRIGGER record_pora_event_report AFTER INSERT OR UPDATE OF version ON pora_event_reports
  FOR EACH ROW EXECUTE FUNCTION record_pora_event_report();
ALTER TABLE pora_event_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE pora_event_report_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pora_event_reports,pora_event_report_audit FROM PUBLIC;
REVOKE ALL ON FUNCTION record_pora_event_report() FROM PUBLIC;
COMMIT;
