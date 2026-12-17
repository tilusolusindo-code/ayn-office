ALTER TABLE google_calendar_connections ADD COLUMN api_retry_at INTEGER NOT NULL DEFAULT 0;

CREATE TABLE google_calendar_pull (
  subject TEXT PRIMARY KEY NOT NULL REFERENCES google_calendar_connections(subject) ON DELETE CASCADE,
  calendar_id TEXT NOT NULL,
  generation TEXT NOT NULL,
  epoch INTEGER NOT NULL DEFAULT 1,
  sync_token TEXT,
  page_token TEXT,
  lease TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE google_calendar_candidates (
  subject TEXT NOT NULL REFERENCES google_calendar_pull(subject) ON DELETE CASCADE,
  event_id TEXT NOT NULL,
  etag TEXT NOT NULL,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL CHECK (ends_at > starts_at),
  epoch INTEGER NOT NULL,
  PRIMARY KEY (subject, event_id)
) STRICT;

CREATE INDEX google_candidates_by_start ON google_calendar_candidates(subject, epoch, starts_at, event_id);

CREATE TABLE google_calendar_imports (
  workspace_id TEXT NOT NULL,
  google_subject TEXT NOT NULL,
  calendar_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  agenda_id TEXT NOT NULL,
  imported_by TEXT NOT NULL REFERENCES identities(subject),
  imported_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, google_subject, calendar_id, event_id),
  FOREIGN KEY (workspace_id, agenda_id) REFERENCES agenda_entries(workspace_id, id)
) STRICT;

CREATE TRIGGER google_clear_pull AFTER UPDATE OF calendar_id, revoking ON google_calendar_connections
WHEN NEW.calendar_id IS NOT OLD.calendar_id OR NEW.revoking > OLD.revoking
BEGIN
  DELETE FROM google_calendar_pull WHERE subject = NEW.subject;
END;

CREATE TRIGGER google_import_agenda AFTER INSERT ON google_calendar_imports
BEGIN
  INSERT INTO agenda_entries(
    workspace_id, id, owner_subject, visibility, title, location, notes,
    starts_at, ends_at, status, version, created_at, updated_at, updated_by
  )
  SELECT NEW.workspace_id, NEW.agenda_id, NEW.imported_by, 'office', title, '', '',
    starts_at, ends_at, 'scheduled', 1, NEW.imported_at, NEW.imported_at, NEW.imported_by
  FROM google_calendar_candidates WHERE subject = NEW.imported_by AND event_id = NEW.event_id;
  DELETE FROM google_calendar_candidates WHERE subject = NEW.imported_by AND event_id = NEW.event_id;
END;
