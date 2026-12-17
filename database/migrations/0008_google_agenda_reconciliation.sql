ALTER TABLE google_calendar_imports ADD COLUMN source_etag TEXT;
ALTER TABLE agenda_google_sync ADD COLUMN accepted_fingerprint TEXT;
ALTER TABLE agenda_google_sync ADD COLUMN review_hold INTEGER NOT NULL DEFAULT 0 CHECK (review_hold IN (0, 1));

CREATE VIEW google_agenda_sources AS
SELECT workspace_id, agenda_id, subject, google_subject, calendar_id, remote_id AS event_id,
  'linked' AS source, generation, NULL AS source_etag, accepted_fingerprint
FROM agenda_google_sync
UNION ALL
SELECT workspace_id, agenda_id, imported_by, google_subject, calendar_id, event_id,
  'imported', NULL, source_etag, NULL
FROM google_calendar_imports;

CREATE TABLE google_agenda_reviews (
  subject TEXT NOT NULL REFERENCES google_calendar_pull(subject) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL,
  agenda_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  epoch INTEGER NOT NULL,
  change TEXT NOT NULL CHECK (change IN ('update', 'cancel')),
  title TEXT,
  starts_at INTEGER,
  ends_at INTEGER,
  fingerprint TEXT,
  PRIMARY KEY (subject, workspace_id, agenda_id),
  FOREIGN KEY (workspace_id, agenda_id) REFERENCES agenda_entries(workspace_id, id),
  CHECK (
    (change = 'update' AND title IS NOT NULL AND starts_at IS NOT NULL AND ends_at > starts_at AND fingerprint IS NOT NULL)
    OR (change = 'cancel' AND title IS NULL AND starts_at IS NULL AND ends_at IS NULL AND fingerprint IS NULL)
  )
) STRICT;

CREATE TABLE google_agenda_decisions (
  workspace_id TEXT NOT NULL,
  agenda_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  actor_subject TEXT NOT NULL REFERENCES identities(subject),
  local_version INTEGER NOT NULL,
  choice TEXT NOT NULL CHECK (choice IN ('google', 'local')),
  decided_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, agenda_id, revision),
  FOREIGN KEY (workspace_id, agenda_id) REFERENCES agenda_entries(workspace_id, id)
) STRICT;

CREATE TRIGGER google_apply_agenda_review AFTER INSERT ON google_agenda_decisions
BEGIN
  UPDATE agenda_entries SET
    title = COALESCE((SELECT title FROM google_agenda_reviews WHERE subject = NEW.actor_subject
      AND workspace_id = NEW.workspace_id AND agenda_id = NEW.agenda_id), title),
    starts_at = COALESCE((SELECT starts_at FROM google_agenda_reviews WHERE subject = NEW.actor_subject
      AND workspace_id = NEW.workspace_id AND agenda_id = NEW.agenda_id), starts_at),
    ends_at = COALESCE((SELECT ends_at FROM google_agenda_reviews WHERE subject = NEW.actor_subject
      AND workspace_id = NEW.workspace_id AND agenda_id = NEW.agenda_id), ends_at),
    status = CASE WHEN (SELECT change FROM google_agenda_reviews WHERE subject = NEW.actor_subject
      AND workspace_id = NEW.workspace_id AND agenda_id = NEW.agenda_id) = 'cancel' THEN 'cancelled' ELSE status END,
    version = version + 1,
    updated_at = NEW.decided_at,
    updated_by = NEW.actor_subject
  WHERE workspace_id = NEW.workspace_id AND id = NEW.agenda_id AND NEW.choice = 'google';
  UPDATE agenda_google_sync SET
    applied_version = NEW.local_version + 1,
    accepted_fingerprint = (SELECT fingerprint FROM google_agenda_reviews WHERE subject = NEW.actor_subject
      AND workspace_id = NEW.workspace_id AND agenda_id = NEW.agenda_id),
    meet_status = CASE WHEN (SELECT change FROM google_agenda_reviews WHERE subject = NEW.actor_subject
      AND workspace_id = NEW.workspace_id AND agenda_id = NEW.agenda_id) = 'cancel' THEN 'none' ELSE meet_status END,
    meet_url = CASE WHEN (SELECT change FROM google_agenda_reviews WHERE subject = NEW.actor_subject
      AND workspace_id = NEW.workspace_id AND agenda_id = NEW.agenda_id) = 'cancel' THEN NULL ELSE meet_url END,
    last_error = NULL,
    blocked_version = NULL,
    review_hold = 0
  WHERE workspace_id = NEW.workspace_id AND agenda_id = NEW.agenda_id AND NEW.choice = 'google';
  DELETE FROM google_agenda_reviews WHERE subject = NEW.actor_subject
    AND workspace_id = NEW.workspace_id AND agenda_id = NEW.agenda_id AND revision = NEW.revision;
END;
