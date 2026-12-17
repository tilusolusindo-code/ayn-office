ALTER TABLE google_calendar_connections ADD COLUMN sync_generation TEXT;

UPDATE google_calendar_connections SET sync_generation = lower(hex(randomblob(16)));

CREATE TRIGGER google_assign_sync_generation AFTER INSERT ON google_calendar_connections
BEGIN
  UPDATE google_calendar_connections SET sync_generation = lower(hex(randomblob(16))) WHERE subject = NEW.subject;
END;

CREATE TABLE agenda_google_sync (
  workspace_id TEXT NOT NULL,
  agenda_id TEXT NOT NULL,
  subject TEXT NOT NULL REFERENCES identities(subject),
  calendar_id TEXT NOT NULL,
  google_subject TEXT NOT NULL,
  generation TEXT NOT NULL,
  remote_id TEXT NOT NULL UNIQUE,
  request_meet INTEGER NOT NULL CHECK (request_meet IN (0, 1)),
  applied_version INTEGER NOT NULL DEFAULT 0,
  meet_status TEXT NOT NULL DEFAULT 'none' CHECK (meet_status IN ('none', 'pending', 'ready', 'failed')),
  meet_url TEXT,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  lease TEXT,
  lease_expires_at INTEGER NOT NULL DEFAULT 0,
  blocked_version INTEGER,
  last_error TEXT CHECK (last_error IN ('temporary', 'remote_conflict', 'google_reauth')),
  PRIMARY KEY (workspace_id, agenda_id),
  FOREIGN KEY (workspace_id, agenda_id) REFERENCES agenda_entries(workspace_id, id),
  CHECK ((meet_status = 'ready') = (meet_url IS NOT NULL))
) STRICT;

CREATE INDEX agenda_google_due ON agenda_google_sync(next_attempt_at, workspace_id, agenda_id);
