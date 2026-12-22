BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

CREATE TABLE google_calendar_pull (
  subject TEXT PRIMARY KEY NOT NULL REFERENCES google_calendar_connections(subject) ON DELETE CASCADE,
  calendar_id TEXT NOT NULL,
  generation TEXT NOT NULL,
  epoch BIGINT NOT NULL DEFAULT 1,
  sync_token TEXT,
  page_token TEXT,
  lease TEXT,
  lease_until BIGINT NOT NULL DEFAULT 0,
  next_at BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE google_calendar_candidates (
  subject TEXT NOT NULL REFERENCES google_calendar_pull(subject) ON DELETE CASCADE,
  event_id TEXT COLLATE "C" NOT NULL,
  etag TEXT NOT NULL,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  starts_at BIGINT NOT NULL,
  ends_at BIGINT NOT NULL CHECK (ends_at > starts_at),
  epoch BIGINT NOT NULL,
  PRIMARY KEY (subject, event_id)
);

CREATE INDEX google_candidates_by_start ON google_calendar_candidates(subject, epoch, starts_at, event_id);

CREATE VIEW google_agenda_sources WITH (security_invoker = true) AS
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
  epoch BIGINT NOT NULL,
  change TEXT NOT NULL CHECK (change IN ('update', 'cancel')),
  title TEXT,
  starts_at BIGINT,
  ends_at BIGINT,
  fingerprint TEXT,
  PRIMARY KEY (subject, workspace_id, agenda_id),
  FOREIGN KEY (workspace_id, agenda_id) REFERENCES agenda_entries(workspace_id, id),
  CHECK (
    (change = 'update' AND title IS NOT NULL AND starts_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at > starts_at AND fingerprint IS NOT NULL)
    OR (change = 'cancel' AND title IS NULL AND starts_at IS NULL AND ends_at IS NULL AND fingerprint IS NULL)
  )
);

CREATE TABLE google_agenda_decisions (
  workspace_id TEXT NOT NULL,
  agenda_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  actor_subject TEXT NOT NULL REFERENCES identities(subject),
  local_version BIGINT NOT NULL,
  choice TEXT NOT NULL CHECK (choice IN ('google', 'local')),
  decided_at BIGINT NOT NULL,
  PRIMARY KEY (workspace_id, agenda_id, revision),
  FOREIGN KEY (workspace_id, agenda_id) REFERENCES agenda_entries(workspace_id, id)
);


-- Creation of the agenda row and its import link commit together.
ALTER TABLE google_calendar_imports
  ALTER CONSTRAINT google_calendar_imports_workspace_id_agenda_id_fkey DEFERRABLE INITIALLY DEFERRED;

CREATE FUNCTION clear_google_pull() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
BEGIN
  DELETE FROM google_calendar_pull WHERE subject = NEW.subject;
  RETURN NULL;
END;
$$;

CREATE TRIGGER google_clear_pull AFTER UPDATE OF calendar_id, revoking ON google_calendar_connections
FOR EACH ROW WHEN (NEW.calendar_id IS DISTINCT FROM OLD.calendar_id OR NEW.revoking > OLD.revoking)
EXECUTE FUNCTION clear_google_pull();

CREATE FUNCTION import_google_agenda() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
BEGIN
  INSERT INTO agenda_entries(workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,
    status,version,created_at,updated_at,updated_by)
  SELECT NEW.workspace_id,NEW.agenda_id,NEW.imported_by,'office',c.title,'','',c.starts_at,c.ends_at,
    'scheduled',1,NEW.imported_at,NEW.imported_at,NEW.imported_by
  FROM google_calendar_candidates c
  JOIN google_calendar_pull p ON p.subject=c.subject AND p.epoch=c.epoch
  JOIN google_calendar_connections g ON g.subject=p.subject AND g.calendar_id=p.calendar_id
    AND g.sync_generation=p.generation AND g.revoking=0
  WHERE c.subject=NEW.imported_by AND c.event_id=NEW.event_id AND c.etag=NEW.source_etag
    AND g.workspace_id=NEW.workspace_id AND g.google_subject=NEW.google_subject AND p.calendar_id=NEW.calendar_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Google candidate no longer current' USING ERRCODE='40001'; END IF;
  DELETE FROM google_calendar_candidates WHERE subject=NEW.imported_by AND event_id=NEW.event_id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER google_import_agenda AFTER INSERT ON google_calendar_imports
FOR EACH ROW EXECUTE FUNCTION import_google_agenda();

CREATE FUNCTION apply_google_agenda_review() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
DECLARE proposal google_agenda_reviews%ROWTYPE;
BEGIN
  SELECT * INTO STRICT proposal FROM google_agenda_reviews
  WHERE subject=NEW.actor_subject AND workspace_id=NEW.workspace_id AND agenda_id=NEW.agenda_id
    AND revision=NEW.revision;
  IF NEW.choice='google' THEN
    UPDATE agenda_entries SET title=COALESCE(proposal.title,title),
      starts_at=COALESCE(proposal.starts_at,starts_at), ends_at=COALESCE(proposal.ends_at,ends_at),
      status=CASE WHEN proposal.change='cancel' THEN 'cancelled' ELSE status END,
      version=version+1,updated_at=NEW.decided_at,updated_by=NEW.actor_subject
    WHERE workspace_id=NEW.workspace_id AND id=NEW.agenda_id AND version=NEW.local_version AND status='scheduled';
    IF NOT FOUND THEN RAISE EXCEPTION 'Local agenda version changed' USING ERRCODE='40001'; END IF;

    UPDATE agenda_google_sync SET applied_version=NEW.local_version+1,
      accepted_fingerprint=proposal.fingerprint,
      meet_status=CASE WHEN proposal.change='cancel' THEN 'none' ELSE meet_status END,
      meet_url=CASE WHEN proposal.change='cancel' THEN NULL ELSE meet_url END,
      last_error=NULL,blocked_version=NULL,review_hold=0
    WHERE workspace_id=NEW.workspace_id AND agenda_id=NEW.agenda_id;
  END IF;
  DELETE FROM google_agenda_reviews WHERE subject=NEW.actor_subject AND workspace_id=NEW.workspace_id
    AND agenda_id=NEW.agenda_id AND revision=NEW.revision;
  RETURN NULL;
END;
$$;

CREATE TRIGGER google_apply_agenda_review AFTER INSERT ON google_agenda_decisions
FOR EACH ROW EXECUTE FUNCTION apply_google_agenda_review();

ALTER TABLE google_calendar_pull ENABLE ROW LEVEL SECURITY;
ALTER TABLE google_calendar_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE google_agenda_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE google_agenda_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON google_calendar_pull,google_calendar_candidates,google_agenda_reviews,google_agenda_decisions,
  google_agenda_sources FROM PUBLIC;
REVOKE ALL ON FUNCTION clear_google_pull(),import_google_agenda(),apply_google_agenda_review() FROM PUBLIC;
COMMIT;
