BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

CREATE TABLE agenda_google_sync (
  workspace_id TEXT NOT NULL,
  agenda_id TEXT NOT NULL,
  subject TEXT NOT NULL REFERENCES identities(subject),
  calendar_id TEXT NOT NULL,
  google_subject TEXT NOT NULL,
  generation TEXT NOT NULL,
  remote_id TEXT NOT NULL UNIQUE,
  request_meet INTEGER NOT NULL CHECK (request_meet IN (0, 1)),
  applied_version BIGINT NOT NULL DEFAULT 0,
  meet_status TEXT NOT NULL DEFAULT 'none' CHECK (meet_status IN ('none', 'pending', 'ready', 'failed')),
  meet_url TEXT,
  next_attempt_at BIGINT NOT NULL DEFAULT 0,
  lease TEXT,
  lease_expires_at BIGINT NOT NULL DEFAULT 0,
  blocked_version BIGINT,
  accepted_fingerprint TEXT,
  review_hold INTEGER NOT NULL DEFAULT 0 CHECK (review_hold IN (0, 1)),
  last_error TEXT CHECK (last_error IN ('temporary', 'remote_conflict', 'google_reauth')),
  PRIMARY KEY (workspace_id, agenda_id),
  FOREIGN KEY (workspace_id, agenda_id) REFERENCES agenda_entries(workspace_id, id),
  CHECK ((meet_status = 'ready') = (meet_url IS NOT NULL))
);

CREATE INDEX agenda_google_due ON agenda_google_sync(next_attempt_at, workspace_id, agenda_id);

-- The import repository will add the pull and reconciliation machinery in a later migration.
CREATE TABLE google_calendar_imports (
  workspace_id TEXT NOT NULL,
  google_subject TEXT NOT NULL,
  calendar_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  agenda_id TEXT NOT NULL,
  imported_by TEXT NOT NULL REFERENCES identities(subject),
  imported_at BIGINT NOT NULL,
  source_etag TEXT,
  PRIMARY KEY (workspace_id, google_subject, calendar_id, event_id),
  FOREIGN KEY (workspace_id, agenda_id) REFERENCES agenda_entries(workspace_id, id)
);

CREATE UNIQUE INDEX google_imports_by_agenda ON google_calendar_imports(workspace_id, agenda_id);

CREATE FUNCTION skip_local_agenda_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
BEGIN
  UPDATE agenda_google_sync SET applied_version = NEW.version
  WHERE workspace_id = NEW.workspace_id AND agenda_id = NEW.id
    AND applied_version = OLD.version AND lease_expires_at <= epoch_seconds() AND last_error IS NULL;
  RETURN NULL;
END;
$$;

CREATE TRIGGER google_skip_local_only_agenda_change AFTER UPDATE OF version ON agenda_entries
FOR EACH ROW WHEN (OLD.title=NEW.title AND OLD.starts_at=NEW.starts_at AND OLD.ends_at=NEW.ends_at
  AND OLD.visibility=NEW.visibility AND OLD.status=NEW.status)
EXECUTE FUNCTION skip_local_agenda_change();

ALTER TABLE agenda_google_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE google_calendar_imports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON agenda_google_sync, google_calendar_imports FROM PUBLIC;
REVOKE ALL ON FUNCTION skip_local_agenda_change() FROM PUBLIC;
COMMIT;
