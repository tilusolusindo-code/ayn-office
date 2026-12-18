CREATE TABLE pora_event_reports (
  workspace_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  results TEXT NOT NULL,
  evaluation TEXT NOT NULL,
  follow_up TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','final')),
  version INTEGER NOT NULL DEFAULT 1,
  author_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  updated_by TEXT NOT NULL REFERENCES mandates(id),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(workspace_id,event_id),
  FOREIGN KEY(workspace_id,event_id) REFERENCES pora_events(workspace_id,id)
) STRICT;

CREATE TABLE pora_event_report_audit (
  workspace_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  status TEXT NOT NULL,
  results TEXT NOT NULL,
  evaluation TEXT NOT NULL,
  follow_up TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  PRIMARY KEY(workspace_id,event_id,version),
  FOREIGN KEY(workspace_id,event_id) REFERENCES pora_event_reports(workspace_id,event_id)
) STRICT;

CREATE TRIGGER pora_event_report_created AFTER INSERT ON pora_event_reports
BEGIN
  INSERT INTO pora_event_report_audit VALUES
    (NEW.workspace_id,NEW.event_id,NEW.version,NEW.updated_by,NEW.status,NEW.results,NEW.evaluation,NEW.follow_up,NEW.updated_at);
END;

CREATE TRIGGER pora_event_report_updated AFTER UPDATE OF version ON pora_event_reports
BEGIN
  INSERT INTO pora_event_report_audit VALUES
    (NEW.workspace_id,NEW.event_id,NEW.version,NEW.updated_by,NEW.status,NEW.results,NEW.evaluation,NEW.follow_up,NEW.updated_at);
END;
